const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'suachua_thang',
  port: Number(process.env.DB_PORT) || 3306,
  connectTimeout: 10000,
  compress: true
};

const pool = mysql.createPool(dbConfig);

// Keep the config available just in case we need a raw connection later
pool.dbConfig = dbConfig;

module.exports = pool;
