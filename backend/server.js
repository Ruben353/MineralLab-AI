// backend/server.js
"use strict";

const express = require("express");
const path = require("path");
const cors = require("cors");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { sql, getPool } = require("./conexion");
const OpenAI = require("openai");

// ==================== OPENAI CLIENT ====================
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// ==================== APP ====================
const app = express();
const PORT = parseInt(process.env.PORT || "3000", 10);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../frontend")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/index.html"));
});

// ==================== HELPERS ====================

// Normaliza texto para comparar (sin tildes, minúsculas, etc.)
const normalize = (text = "") =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[?¿!¡.,;:()“”"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Convierte una fila de la base de datos en un texto legible
function filaToTexto(row) {
  return Object.entries(row)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" | ");
}

// ==================== MAPEO TABLAS ====================

const MAP = [
  {
    palabras: [
      // palabras genéricas
      "experimento",
      "experimentos",
      "elemento",
      "elementos",
      "analizado",
      "analizados",
      "registro",
      "registros",
      "tabla",
      "datos",
      // nombres de columnas o partes de ellos
      "metodo",
      "separacion",
      "metodo_separacion",
      "pureza",
      "costo",
      "operacion",
      "consumo",
      "energia",
      "impacto",
      "ambiental",
      "algoritmo",
      "ia",
      "modelo",
      "precision",
    ],
    tabla: "Experimentos",
    columnasPreferidas: [
      "Elemento_Analizado",
      "Metodo_Separacion",
      "Pureza_Obtenida",
      "Algoritmo_AI",
      "Precision_Modelo",
    ],
  },
];

// columnas de la tabla Experimentos y alias de lenguaje natural
const COLUMNAS_EXPERIMENTOS = [
  { nombre: "ID_Registro", alias: ["id", "registro", "identificador"] },
  {
    nombre: "Fecha_Registro",
    alias: ["fecha", "fecha_registro"],
  },
  {
    nombre: "Elemento_Analizado",
    alias: ["elemento", "elemento_analizado"],
  },
  {
    nombre: "Metodo_Separacion",
    alias: ["metodo", "separacion", "metodo_separacion"],
  },
  {
    nombre: "Pureza_Obtenida",
    alias: ["pureza", "pureza_obtenida"],
  },
  {
    nombre: "Costo_Operacion",
    alias: ["costo", "costo_operacion"],
  },
  {
    nombre: "Consumo_Energia",
    alias: ["consumo", "energia", "consumo_energia"],
  },
  {
    nombre: "Impacto_Ambiental",
    alias: ["impacto", "ambiental", "impacto_ambiental"],
  },
  {
    nombre: "Algoritmo_AI",
    alias: ["algoritmo", "ia", "algoritmo_ai"],
  },
  {
    nombre: "Precision_Modelo",
    alias: ["precision", "precision_modelo"],
  },
];

// ==================== DB HELPERS ====================

async function getFirstTextColumn(pool, schema, table) {
  const r = await pool
    .request()
    .input("schema", sql.NVarChar, schema)
    .input("table", sql.NVarChar, table)
    .query(`
      SELECT TOP 1 COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table
        AND DATA_TYPE IN ('varchar','nvarchar','char','nchar','text','ntext')
      ORDER BY ORDINAL_POSITION
    `);
  return r.recordset[0]?.COLUMN_NAME || null;
}

function detectIntent(qNormalizado) {
  for (const m of MAP) {
    for (const p of m.palabras) {
      if (qNormalizado.includes(p)) return m;
    }
  }
  return null;
}

// detecta si el usuario está pidiendo una columna concreta
function detectarColumna(qNormalizado) {
  for (const col of COLUMNAS_EXPERIMENTOS) {
    for (const alias of col.alias) {
      if (qNormalizado.includes(alias)) {
        return col.nombre;
      }
    }
  }
  return null;
}

// Devuelve una columna de texto para preguntas generales
async function selectPreferredOrFirstText(
  pool,
  schema,
  table,
  preferidas = [],
  top = 50
) {
  const colsQ = await pool
    .request()
    .input("schema", sql.NVarChar, schema)
    .input("table", sql.NVarChar, table)
    .query(`
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table
    `);

  const cols = colsQ.recordset.map((x) => x.COLUMN_NAME);
  const elegida =
    preferidas.find((c) => cols.includes(c)) ||
    (await getFirstTextColumn(pool, schema, table)) ||
    cols[0];

  const r = await pool
    .request()
    .query(`SELECT TOP (${top}) [${elegida}] FROM [${schema}].[${table}]`);

  return {
    columna: elegida,
    valores: r.recordset.map((row) => String(row[elegida])),
  };
}

// ==================== API: /api/preguntas ====================

app.post("/api/preguntas", async (req, res) => {
  try {
    const raw = req.body?.pregunta || "";
    const q = normalize(raw);
    const pool = await getPool();

    const intent = detectIntent(q);
    let respuesta = "";
    let textos = [];
    let rows = [];

    if (intent) {
      const schema = "dbo";
      const table = intent.tabla;

      try {
        // 1. ¿La pregunta menciona un ID? (ej: "id 3", "registro 5")
        const numeroEnPregunta = raw.match(/\b\d+\b/); // primer número encontrado
        if ((q.includes("id") || q.includes("registro")) && numeroEnPregunta) {
          const id = parseInt(numeroEnPregunta[0], 10);

          const r = await pool
            .request()
            .input("id", sql.Int, id)
            .query(`
              SELECT *
              FROM [${schema}].[${table}]
              WHERE ID_Registro = @id
            `);

          if (!r.recordset.length) {
            respuesta = `No se encontró ningún experimento con ID ${id}.`;
          } else {
            respuesta = `Experimento con ID ${id}:`;
            rows = r.recordset;
            textos = r.recordset.map((row) => filaToTexto(row));
          }
        } else {
          // 2. ¿Menciona un elemento? (ej: "neodimio", "lantano")
          const elemsQ = await pool.request().query(`
            SELECT DISTINCT Elemento_Analizado
            FROM [${schema}].[${table}]
          `);

          const elementos = elemsQ.recordset.map(
            (r) => r.Elemento_Analizado
          );

          const elementoEncontrado =
            elementos.find((e) => q.includes(normalize(e))) || null;

          if (elementoEncontrado) {
            const r = await pool
              .request()
              .input("elem", sql.NVarChar, elementoEncontrado)
              .query(`
                SELECT *
                FROM [${schema}].[${table}]
                WHERE Elemento_Analizado = @elem
              `);

            if (!r.recordset.length) {
              respuesta = `No se encontraron experimentos para el elemento ${elementoEncontrado}.`;
            } else {
              respuesta = `Experimentos para el elemento ${elementoEncontrado}:`;
              rows = r.recordset;
              textos = r.recordset.map((row) => filaToTexto(row));
            }
          } else {
            // 3. ¿Está pidiendo una columna concreta? (ej: "muestrame pureza", "Metodo_Separacion")
            const columnaSolicitada = detectarColumna(q);

            if (columnaSolicitada) {
              const r = await pool.request().query(`
                SELECT TOP (50) [${columnaSolicitada}]
                FROM [${schema}].[${table}]
              `);

              if (!r.recordset.length) {
                respuesta = `No hay datos en la columna ${columnaSolicitada}.`;
              } else {
                respuesta = `Mostrando columna ${columnaSolicitada} de ${table}:`;
                rows = r.recordset; // la tabla tendrá solo esa columna
                textos = r.recordset.map((row) =>
                  filaToTexto(row)
                );
              }
            } else {
              // 4. Pregunta general → listar algunos experimentos
              const { columna, valores } = await selectPreferredOrFirstText(
                pool,
                schema,
                table,
                intent.columnasPreferidas,
                50
              );

              const full = await pool.request().query(`
                SELECT TOP (50) *
                FROM [${schema}].[${table}]
              `);

              rows = full.recordset;

              if (!valores.length) {
                respuesta = `No hay ${table.toLowerCase()} registrados.`;
              } else {
                respuesta = `${table} registrados (columna ${columna}): ${valores.join(
                  ", "
                )}`;
                textos = valores
                  .slice(0, 20)
                  .map((v) => `${table}: ${v}`);
              }
            }
          }
        }
      } catch (e) {
        console.error(`Error leyendo ${schema}.${table}:`, e.message);
        respuesta = `Error al leer datos de ${table}`;
      }
    } else {
      respuesta = "❌ La pregunta no corresponde a la base de datos.";
    }

    return res.json({
      message: textos.length ? "Resultados encontrados:" : respuesta,
      resultados: textos.map((t) => ({ texto: t })), // por si quieres seguir viendo el texto
      rows, // 👉 tabla cruda para el frontend
    });
  } catch (err) {
    console.error("❌ Error en /api/preguntas:", err.message);
    res.status(500).json({ error: "Error procesando la pregunta." });
  }
});

// ==================== API: /api/ia ====================

app.post("/api/ia", async (req, res) => {
  try {
    const raw = req.body?.pregunta || "";
    if (!raw) {
      return res.json({
        message: "No se envió ninguna pregunta",
        resultados: [],
      });
    }

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: "Eres un asistente útil y claro." },
        { role: "user", content: raw },
      ],
    });

    const respuesta = completion.choices[0].message.content;

    return res.json({
      message: "Respuesta IA:",
      resultados: [{ texto: respuesta }],
    });
  } catch (err) {
    console.error("❌ Error en /api/ia:", err.message);
    res.status(500).json({ error: "Error consultando la IA." });
  }
});

// ==================== START ====================

app.listen(PORT, () => {
  console.log(`⚡ Servidor corriendo en http://localhost:${PORT}`);
});
