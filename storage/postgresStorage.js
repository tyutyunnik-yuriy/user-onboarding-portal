const { AsyncLocalStorage } = require("node:async_hooks");
const transactions = new AsyncLocalStorage();
let savepointSequence = 0;
let Pool;

function getPool() {
  const transaction = transactions.getStore();
  if (transaction) {
    if (!transaction.active) throw new Error("Transaction is already closed");
    return transaction.client;
  }
  if (!Pool) {
    try {
      ({ Pool } = require("pg"));
    } catch {
      throw new Error("Для PostgreSQL нужен пакет pg. Выполните: ./bin/install-deps");
    }
  }

  if (!global.pgPool) {
    if (!process.env.DATABASE_URL && !process.env.PGHOST) {
      throw new Error("Для PostgreSQL задайте DATABASE_URL");
    }
    global.pgPool = new Pool({
      ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {}),
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      statement_timeout: 15000
    });
  }

  return global.pgPool;
}

async function withTransaction(callback) {
  const parent = transactions.getStore();
  if (parent) {
    const client = getPool();
    const savepoint = `storage_sp_${++savepointSequence}`;
    await client.query(`savepoint ${savepoint}`);
    try {
      const result = await callback();
      await client.query(`release savepoint ${savepoint}`);
      return result;
    } catch (error) {
      await client.query(`rollback to savepoint ${savepoint}`);
      await client.query(`release savepoint ${savepoint}`);
      throw error;
    }
  }
  const client = await getPool().connect();
  const context = { client, active: true };
  try {
    await client.query("begin");
    return await transactions.run(context, async () => {
      const result = await callback();
      await client.query("commit");
      return result;
    });
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    context.active = false;
    client.release();
  }
}

function toIso(value) {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function requestFromRow(row) {
  const payload = row.payload || {};
  return {
    ...payload,
    id: row.id,
    requestType: row.request_type,
    status: row.status,
    source: row.source,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    history: row.history || [],
    adExecution: row.ad_execution || null
  };
}

function userFromRow(row) {
  return {
    id: row.id,
    lastName: row.last_name || "",
    firstName: row.first_name || "",
    middleName: row.middle_name || "",
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || "",
    telegramChatId: row.telegram_chat_id || "",
    telegramUserId: row.telegram_user_id || "",
    department: row.department,
    subdivision: row.subdivision || "",
    position: row.position,
    manager: row.manager,
    isDepartmentManager: Boolean(row.is_department_manager),
    managedSubdivisions: Array.isArray(row.managed_subdivisions) ? row.managed_subdivisions : [],
    accessLevel: row.access_level || "",
    systems: Array.isArray(row.systems) ? row.systems : [],
    status: row.status,
    createdAt: row.created_at ? toIso(row.created_at) : "",
    updatedAt: row.updated_at ? toIso(row.updated_at) : ""
  };
}

function dictionaryItemFromRow(row) {
  return {
    id: row.id,
    type: row.type,
    value: row.value,
    metadata: row.metadata || {},
    status: row.status,
    createdAt: row.created_at ? toIso(row.created_at) : "",
    updatedAt: row.updated_at ? toIso(row.updated_at) : ""
  };
}

function portalUserFromRow(row, { includeCredentials = false } = {}) {
  const user = {
    id: row.id,
    username: row.username,
    telegramUserId: row.telegram_user_id || "",
    role: row.role,
    status: row.status,
    createdAt: row.created_at ? toIso(row.created_at) : "",
    updatedAt: row.updated_at ? toIso(row.updated_at) : ""
  };
  if (includeCredentials) {
    user.passwordHash = row.password_hash;
    user.passwordSalt = row.password_salt;
  }
  return user;
}

function groupDictionaryItems(items) {
  return items.reduce(
    (groups, item) => {
      if (!groups[item.type]) groups[item.type] = [];
      groups[item.type].push(item);
      return groups;
    },
    { departments: [], positions: [], subdivisions: [], managers: [], accessLevels: [], systems: [] }
  );
}

async function init() {
  await getPool().query("select 1");
}

async function health() {
  await getPool().query("select 1");
  return true;
}

async function lockBusinessData() {
  if (!transactions.getStore()) throw new Error("Business lock requires a transaction");
  await getPool().query("select pg_advisory_xact_lock(814720317)");
}

async function saveExecution(id, report, employeeId) {
  await getPool().query("update requests set payload=payload || $2::jsonb where id=$1", [id, JSON.stringify({ executionReport: report, effectEmployeeId: employeeId })]);
}

async function enqueueNotification(id) {
  await getPool().query("insert into notification_jobs(request_id) values($1) on conflict do nothing", [id]);
}

async function createAdJob(id, requestId) {
  return (await getPool().query("insert into ad_jobs(id,request_id) values($1,$2) returning id,status", [id, requestId])).rows[0];
}

async function claimAdJob(token) {
  const result = await getPool().query("update ad_jobs set status='running',claim_token=$1,lease_until=now()+interval '10 minutes',updated_at=now() where id=(select id from ad_jobs where status='queued' order by created_at for update skip locked limit 1) returning *", [token]);
  return result.rows[0] || null;
}

async function findAdJob(id) {
  return (await getPool().query("select * from ad_jobs where id=$1 for update", [id])).rows[0] || null;
}

async function hasActiveAdJob(requestId) {
  return (await getPool().query("select 1 from ad_jobs where request_id=$1 and status in ('queued','running')", [requestId])).rowCount > 0;
}

async function cancelQueuedAdJob(requestId) {
  return (await getPool().query("update ad_jobs set status='failed',report=$2::jsonb,updated_at=clock_timestamp() where request_id=$1 and status='queued' returning id", [requestId, JSON.stringify({ summary: "Отменено администратором до выдачи агенту" })])).rowCount > 0;
}

async function employeeHasActiveAdJob(employeeId, email) {
  return (await getPool().query("select 1 from ad_jobs j join requests r on r.id=j.request_id where j.status in ('queued','running') and (r.payload->>'employeeId'=$1 or lower(r.payload->>'email')=lower($2)) limit 1", [employeeId, email])).rowCount > 0;
}

async function finishAdJob(id, success, report) {
  await getPool().query("update ad_jobs set status=$2,report=$3::jsonb,updated_at=clock_timestamp() where id=$1", [id, success ? "succeeded" : "failed", JSON.stringify(report)]);
}

async function nextNotification() {
  const result = await getPool().query("select * from notification_jobs where completed_at is null and next_attempt_at<=now() order by next_attempt_at for update skip locked limit 1");
  return result.rows[0] || null;
}

async function updateNotification(job, error = "") {
  const done = job.manager_sent && job.admin_sent;
  await getPool().query("update notification_jobs set manager_sent=$2,admin_sent=$3,attempts=attempts+1,next_attempt_at=now()+($4::int * interval '1 second'),completed_at=case when $5 then now() else null end,last_error=$6 where request_id=$1", [job.request_id, job.manager_sent, job.admin_sent, Math.min(3600, 10 * 2 ** Math.min(job.attempts, 8)), done, error ? "Доставка не выполнена; назначен повтор" : ""]);
}

async function listRequests() {
  const result = await getPool().query(`
    select
      r.*,
      (select json_build_object('id',j.id,'status',j.status,'report',j.report,'updatedAt',j.updated_at,'leaseUntil',j.lease_until) from ad_jobs j where j.request_id=r.id order by j.created_at desc limit 1) as ad_execution,
      coalesce(
        json_agg(
          json_build_object(
            'at', h.created_at,
            'status', h.status,
            'note', h.note
          )
          order by h.created_at, h.id
        ) filter (where h.id is not null),
        '[]'
      ) as history
    from requests r
    left join request_history h on h.request_id = r.id
    group by r.id
    order by r.created_at desc
  `);
  return result.rows.map(requestFromRow);
}

async function createRequest(item) {
  const history = Array.isArray(item.history) ? item.history : [];
  const payload = { ...item };
  delete payload.id;
  delete payload.status;
  delete payload.source;
  delete payload.createdAt;
  delete payload.updatedAt;
  delete payload.history;

  return withTransaction(async () => {
    const client = getPool();
    const result = await client.query(
      `
        insert into requests (id, request_type, status, source, payload, created_at, updated_at)
        values ($1, $2, $3, $4, $5::jsonb, $6, $7)
        returning *
      `,
      [item.id, item.requestType, item.status, item.source, JSON.stringify(payload), item.createdAt, item.updatedAt]
    );

    for (const event of history) {
      await client.query(
        "insert into request_history (request_id, status, note, created_at) values ($1, $2, $3, $4)",
        [item.id, event.status, event.note || "", event.at]
      );
    }

    return requestFromRow({ ...result.rows[0], history });
  });
}

async function findRequestById(id, { forUpdate = false } = {}) {
  if (forUpdate && !transactions.getStore()) throw new Error("FOR UPDATE requires withTransaction");
  const result = await getPool().query(`select * from requests where id = $1${forUpdate ? " for update" : ""}`, [id]);
  if (!result.rows[0]) return null;
  const history = await getPool().query(
    "select created_at as at, status, note from request_history where request_id = $1 order by created_at, id",
    [id]
  );
  return requestFromRow({ ...result.rows[0], history: history.rows });
}

async function updateRequestStatus(id, status, note, at) {
  return withTransaction(async () => {
    const client = getPool();
    const result = await client.query(
      "update requests set status = $2, updated_at = $3 where id = $1 returning *",
      [id, status, at]
    );
    if (result.rowCount === 0) {
      return null;
    }

    await client.query(
      "insert into request_history (request_id, status, note, created_at) values ($1, $2, $3, $4)",
      [id, status, note, at]
    );

    return findRequestById(id);
  });
}

async function listUsers({ includeDismissed = false } = {}) {
  const result = await getPool().query(
    `
      select *
      from employees
      where ($1::boolean = true or status <> 'dismissed')
      order by created_at desc
    `,
    [includeDismissed]
  );
  return result.rows.map(userFromRow);
}

async function findActiveUserById(id) {
  const result = await getPool().query("select * from employees where id = $1 and status <> 'dismissed'", [id]);
  return result.rows[0] ? userFromRow(result.rows[0]) : null;
}

async function findUserByEmail(email) {
  const result = await getPool().query("select * from employees where lower(email) = lower($1)", [email]);
  return result.rows[0] ? userFromRow(result.rows[0]) : null;
}

async function createUser(user) {
  const result = await getPool().query(
    `
      insert into employees (id, last_name, first_name, middle_name, full_name, email, phone, telegram_chat_id, department, subdivision, position, manager, is_department_manager, managed_subdivisions, access_level, systems, status, telegram_user_id)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16::jsonb, $17, $18)
      returning *
    `,
    [
      user.id,
      user.lastName || "",
      user.firstName || "",
      user.middleName || "",
      user.fullName,
      user.email,
      user.phone,
      user.telegramChatId || "",
      user.department,
      user.subdivision || user.department || "",
      user.position,
      user.manager,
      Boolean(user.isDepartmentManager),
      JSON.stringify(user.managedSubdivisions || []),
      user.accessLevel || "",
      JSON.stringify(user.systems || []),
      user.status,
      String(user.telegramUserId || "").trim()
    ]
  );
  return userFromRow(result.rows[0]);
}

async function updateUser(id, user) {
  const result = await getPool().query(
    `
      update employees
      set last_name = $2,
          first_name = $3,
          middle_name = $4,
          full_name = $5,
          email = $6,
          phone = $7,
          telegram_chat_id = $8,
          department = $9,
          subdivision = $10,
          position = $11,
          manager = $12,
          is_department_manager = $13,
          managed_subdivisions = $14::jsonb,
          access_level = $15,
          systems = $16::jsonb,
          status = $17,
          telegram_user_id = coalesce($18, telegram_user_id),
          updated_at = now()
      where id = $1
      returning *
    `,
    [
      id,
      user.lastName || "",
      user.firstName || "",
      user.middleName || "",
      user.fullName,
      user.email,
      user.phone,
      user.telegramChatId || "",
      user.department,
      user.subdivision || user.department || "",
      user.position,
      user.manager,
      Boolean(user.isDepartmentManager),
      JSON.stringify(user.managedSubdivisions || []),
      user.accessLevel || "",
      JSON.stringify(user.systems || []),
      user.status,
      user.telegramUserId === undefined ? null : String(user.telegramUserId || "").trim()
    ]
  );
  return result.rows[0] ? userFromRow(result.rows[0]) : null;
}

async function listDictionaryItems({ includeArchived = false } = {}) {
  const result = await getPool().query(
    `
      select *
      from dictionary_items
      where ($1::boolean = true or status <> 'archived')
      order by type, value
    `,
    [includeArchived]
  );
  return result.rows.map(dictionaryItemFromRow);
}

async function listDictionaries({ includeArchived = false } = {}) {
  const items = await listDictionaryItems({ includeArchived });
  return groupDictionaryItems(items);
}

async function createDictionaryItem(item) {
  const result = await getPool().query(
    `
      insert into dictionary_items (id, type, value, status, metadata)
      values ($1, $2, $3, $4, $5::jsonb)
      returning *
    `,
    [item.id, item.type, item.value, item.status, JSON.stringify(item.metadata || {})]
  );
  return dictionaryItemFromRow(result.rows[0]);
}

async function updateDictionaryItem(id, item) {
  const previous = (await getPool().query("select * from dictionary_items where id=$1 for update", [id])).rows[0];
  if (previous && previous.value !== item.value) {
    const columns = { departments: "department", subdivisions: "subdivision", positions: "position", accessLevels: "access_level" };
    const column = columns[item.type];
    if (column) await getPool().query(`update employees set ${column}=$2, updated_at=clock_timestamp() where ${column}=$1`, [previous.value, item.value]);
    if (item.type === "departments") await getPool().query("update dictionary_items set metadata=jsonb_set(metadata,'{department}',to_jsonb($2::text)),updated_at=clock_timestamp() where metadata->>'department'=$1", [previous.value, item.value]);
    if (item.type === "subdivisions") {
      await getPool().query("update dictionary_items set metadata=metadata || jsonb_build_object('subdivisions',(select jsonb_agg(case when v=$1 then $2 else v end) from jsonb_array_elements_text(metadata->'subdivisions') v),'subdivision',case when metadata->>'subdivision'=$1 then $2 else metadata->>'subdivision' end),updated_at=clock_timestamp() where metadata->'subdivisions' ? $1", [previous.value, item.value]);
      await getPool().query("update employees set managed_subdivisions=(select jsonb_agg(case when v=$1 then $2 else v end) from jsonb_array_elements_text(managed_subdivisions) v),updated_at=clock_timestamp() where managed_subdivisions ? $1", [previous.value, item.value]);
    }
    if (item.type === "systems") await getPool().query("update employees set systems=(select jsonb_agg(case when v=$1 then $2 else v end) from jsonb_array_elements_text(systems) v),updated_at=clock_timestamp() where systems ? $1", [previous.value, item.value]);
  }
  const result = await getPool().query(
    `
      update dictionary_items
      set type = $2,
          value = $3,
          status = $4,
          metadata = $5::jsonb,
          updated_at = now()
      where id = $1
      returning *
    `,
    [id, item.type, item.value, item.status, JSON.stringify(item.metadata || {})]
  );
  return result.rows[0] ? dictionaryItemFromRow(result.rows[0]) : null;
}

async function listPortalUsers() {
  const result = await getPool().query("select * from portal_users order by created_at desc");
  return result.rows.map((row) => portalUserFromRow(row));
}

async function findPortalUserByUsername(username) {
  const result = await getPool().query(
    "select * from portal_users where lower(username) = lower($1) and status = 'active' limit 1",
    [username]
  );
  return result.rows[0] ? portalUserFromRow(result.rows[0], { includeCredentials: true }) : null;
}

async function createPortalUser(user) {
  const result = await getPool().query(
    `
      insert into portal_users (id, username, password_hash, password_salt, role, status, telegram_user_id)
      values ($1, $2, $3, $4, $5, 'active', $6)
      returning *
    `,
    [user.id, user.username, user.passwordHash, user.passwordSalt, user.role, String(user.telegramUserId || "").trim()]
  );
  return portalUserFromRow(result.rows[0]);
}

async function upgradePortalPassword(id, credentials) {
  const result = await getPool().query("update portal_users set password_hash=$2,password_salt=$3,updated_at=clock_timestamp() where id=$1 and status='active' returning *", [id, credentials.hash, credentials.salt]);
  return result.rows[0] ? portalUserFromRow(result.rows[0]) : null;
}

async function findPortalUserById(id) {
  const result = await getPool().query("select * from portal_users where id = $1 and status = 'active'", [id]);
  return result.rows[0] ? portalUserFromRow(result.rows[0]) : null;
}

async function updatePortalUser(id, changes) {
  const result = await getPool().query(
    "update portal_users set role=$2, status=$3, telegram_user_id=$4, updated_at=clock_timestamp() where id=$1 returning *",
    [id, changes.role, changes.status, changes.telegramUserId || ""]
  );
  return result.rows[0] ? portalUserFromRow(result.rows[0]) : null;
}

async function lockPortalUsers() {
  if (!transactions.getStore()) throw new Error("Portal user lock requires a transaction");
  await getPool().query("lock table portal_users in share row exclusive mode");
}

async function findUserById(id, { forUpdate = false } = {}) {
  if (forUpdate && !transactions.getStore()) throw new Error("Employee lock requires a transaction");
  const result = await getPool().query(`select * from employees where id=$1${forUpdate ? " for update" : ""}`, [id]);
  return result.rows[0] ? userFromRow(result.rows[0]) : null;
}

async function findPortalUserByTelegramId(id) {
  const value = String(id || "").trim();
  if (!value) return null;
  const result = await getPool().query("select * from portal_users where telegram_user_id = $1 and status = 'active'", [value]);
  return result.rows[0] ? portalUserFromRow(result.rows[0]) : null;
}

function auditEventFromRow(row) {
  return { id: row.id, actor: row.actor, action: row.action, entity: row.entity, at: toIso(row.created_at), details: row.details };
}

async function writeAuditEvent(event) {
  const result = await getPool().query(
    "insert into audit_logs (actor, action, entity, created_at, details) values ($1, $2, $3, coalesce($4::timestamptz, now()), $5::jsonb) returning *",
    [event.actor, event.action, event.entity, event.at || null, JSON.stringify(event.details || {})]
  );
  return auditEventFromRow(result.rows[0]);
}

async function listAuditEvents({ limit = 100 } = {}) {
  const count = Number(limit);
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error("Audit limit must be an integer between 1 and 1000");
  const result = await getPool().query("select * from audit_logs order by created_at desc, id desc limit $1", [count]);
  return result.rows.map(auditEventFromRow);
}

module.exports = {
  cancelQueuedAdJob,
  employeeHasActiveAdJob,
  hasActiveAdJob,
  createAdJob,
  claimAdJob,
  findAdJob,
  finishAdJob,
  enqueueNotification,
  nextNotification,
  updateNotification,
  upgradePortalPassword,
  lockBusinessData,
  saveExecution,
  withTransaction,
  findRequestById,
  findPortalUserById,
  updatePortalUser,
  lockPortalUsers,
  findUserById,
  findPortalUserByTelegramId,
  writeAuditEvent,
  listAuditEvents,
  init,
  health,
  listRequests,
  createRequest,
  updateRequestStatus,
  listUsers,
  findActiveUserById,
  findUserByEmail,
  createUser,
  updateUser,
  listDictionaryItems,
  listDictionaries,
  createDictionaryItem,
  updateDictionaryItem,
  listPortalUsers,
  findPortalUserByUsername,
  createPortalUser
};
