'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const { defaultData } = require('./seed/seed');

// Load a local .env file if there is one (Node 20.12+). Real environment variables win.
try { if (process.loadEnvFile) process.loadEnvFile(path.join(__dirname, '.env')); } catch (e) { /* no .env file */ }

function poolConfig() {
  const common = {
    waitForConnections: true, connectionLimit: Number(process.env.DB_POOL) || 10,
    charset: 'utf8mb4', dateStrings: true, multipleStatements: false
  };
  if (process.env.DATABASE_URL) return { uri: process.env.DATABASE_URL, ...common };
  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cipaso',
    ...common
  };
}

const pool = mysql.createPool(poolConfig());

async function waitForDatabase() {
  let last;
  for (let i = 1; i <= 15; i++) {
    try { const c = await pool.getConnection(); c.release(); return; } catch (e) {
      last = e;
      if (i === 1) console.log('  Connecting to MySQL…');
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  const cfg = poolConfig();
  console.error('\n  Could not connect to MySQL: ' + (last && (last.code || last.message)));
  console.error(`  Tried ${cfg.uri ? 'DATABASE_URL' : `${cfg.user}@${cfg.host}:${cfg.port}/${cfg.database}`}`);
  console.error('  Check the DB_HOST, DB_USER, DB_PASSWORD and DB_NAME values in your .env file, and that the database exists.\n');
  process.exit(1);
}

async function tx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    try { await conn.rollback(); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

async function init() {
  await waitForDatabase();

  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').map(s => s.trim()).filter(Boolean)) await pool.query(stmt);

  // One-time first-run setup: signing secret for confirmation codes, plus starter data.
  let [rows] = await pool.query("SELECT v FROM meta WHERE k = 'secret'");
  if (!rows.length) {
    await pool.query("INSERT IGNORE INTO meta (k, v) VALUES ('secret', ?)", [crypto.randomBytes(32).toString('hex')]);
    [rows] = await pool.query("SELECT v FROM meta WHERE k = 'secret'");
  }
  const secret = rows[0].v;

  const [seeded] = await pool.query("SELECT v FROM meta WHERE k = 'seeded'");
  if (!seeded.length) {
    const d = defaultData();
    await tx(async c => {
      await c.query("INSERT IGNORE INTO settings (k, v) VALUES ('main', ?)", [JSON.stringify(d.settings)]);
      for (let i = 0; i < d.categories.length; i++) await c.query('INSERT IGNORE INTO categories (name, position) VALUES (?, ?)', [d.categories[i], i]);
      for (let i = 0; i < d.menu.length; i++) {
        const m = d.menu[i];
        await c.query(
          'INSERT IGNORE INTO menu_items (id, name, description, price, category, image, available, featured, available_from, available_to, position) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [m.id, m.name, m.description, m.price, m.category, m.image, m.available ? 1 : 0, m.featured ? 1 : 0, m.availableFrom, m.availableTo, i]);
      }
      for (let i = 0; i < d.gallery.length; i++) await c.query('INSERT INTO gallery (url, position) VALUES (?, ?)', [d.gallery[i], i]);
      await c.query("INSERT IGNORE INTO meta (k, v) VALUES ('seeded', '1')");
    });
    console.log('  Database was empty, so the starter menu and settings were added.');
  }
  return { secret };
}

module.exports = { pool, tx, init, defaultSettings: () => defaultData().settings };
