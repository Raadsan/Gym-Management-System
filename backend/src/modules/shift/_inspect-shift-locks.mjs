/**
 * Read-only: show InnoDB lock waits / long transactions touching shifts.
 * Does not kill sessions unless --kill-blocking is passed.
 */
import "dotenv/config";
import { prisma } from "../../lib/prisma.js";

const kill = process.argv.includes("--kill-blocking");

const processlist = await prisma.$queryRawUnsafe(`
  SELECT ID, USER, HOST, DB, COMMAND, TIME, STATE, LEFT(INFO, 180) AS INFO
  FROM information_schema.PROCESSLIST
  WHERE COMMAND != 'Sleep' OR TIME > 5
  ORDER BY TIME DESC
  LIMIT 30
`);

const trx = await prisma.$queryRawUnsafe(`
  SELECT trx_id, trx_state, trx_started, trx_mysql_thread_id, trx_query
  FROM information_schema.INNODB_TRX
  ORDER BY trx_started ASC
  LIMIT 20
`);

const locks = await prisma.$queryRawUnsafe(`
  SELECT *
  FROM performance_schema.data_locks
  LIMIT 0
`).catch(() => null);

const json = JSON.stringify(
  { processlist, trx, kill },
  (_k, v) => (typeof v === "bigint" ? v.toString() : v),
  2
);
console.log(json);

if (kill && Array.isArray(trx) && trx.length) {
  for (const row of trx) {
    const id = Number(row.trx_mysql_thread_id);
    if (!Number.isInteger(id) || id <= 0) continue;
    // Only kill long-running idle/old trx holders (TIME inferred from started).
    const started = new Date(row.trx_started).getTime();
    const ageSec = (Date.now() - started) / 1000;
    if (ageSec < 30) continue;
    console.log(JSON.stringify({ killing: id, ageSec, state: row.trx_state }));
    await prisma.$executeRawUnsafe(`KILL ${id}`);
  }
}

await prisma.$disconnect();
