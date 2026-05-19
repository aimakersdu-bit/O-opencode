import mysql from 'mysql2/promise';

async function main() {
  try {
    const conn = await mysql.createConnection("mysql://root:test123@127.0.0.1:3306/opencode");
    console.log("Connected to MySQL!");
    const [tables] = await conn.query("SHOW TABLES");
    console.log("Tables in database:", tables);
    for (const table of tables as any[]) {
      const tableName = Object.values(table)[0] as string;
      const [rows] = await conn.query(`SELECT COUNT(*) as count FROM \`${tableName}\``);
      console.log(`Table: ${tableName}, Row Count: ${(rows as any)[0].count}`);
    }
    await conn.end();
  } catch (e: any) {
    console.error("Error:", e.message);
  }
}

main();
