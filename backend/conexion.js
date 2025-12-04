// backend/conexion.js
"use strict";

const sql = require("mssql");

const config = {
  user: process.env.SQL_SERVER_USER || "sa",
  password: process.env.SQL_SERVER_PASSWORD || "123456789",
  server: process.env.SQL_SERVER_HOST || "localhost",
  database: process.env.SQL_SERVER_DATABASE || "AI_TierrasRaras",
  port: parseInt(process.env.SQL_SERVER_PORT || "1433", 10),
  options: {
    encrypt: false,
    trustServerCertificate: true,
  },
};

let poolPromise;

async function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config)
      .connect()
      .then((pool) => {
        console.log("✅ Conexión exitosa a SQL Server");
        return pool;
      })
      .catch((err) => {
        console.error("❌ Error al conectar a SQL Server:", err.message);
      });
  }
  return poolPromise;
}

module.exports = { sql, getPool };
