const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'suachua_thang',
  port: process.env.DB_PORT || 3306
};

async function check() {
  const connection = await mysql.createConnection(dbConfig);
  try {
    // Check what values 'published' takes and count them
    const [rows] = await connection.query("SELECT published, COUNT(*) as count FROM fs_contents GROUP BY published");
    console.log("Published values in fs_contents:", rows);
    
    // Check if there are other status-like fields
    const [sample] = await connection.query("SELECT id, title, published FROM fs_contents LIMIT 5");
    console.log("Sample rows:", sample);
  } catch(e) {
    console.error(e);
  }
  await connection.end();
}
check();
