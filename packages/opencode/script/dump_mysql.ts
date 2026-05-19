import mysql from 'mysql2/promise';

async function main() {
  const conn = await mysql.createConnection("mysql://root:test123@127.0.0.1:3306")
  await conn.query("DROP DATABASE IF EXISTS opencode")
  await conn.query("CREATE DATABASE opencode")
  console.log("Database recreated successfully")
  await conn.end()
}

main()
