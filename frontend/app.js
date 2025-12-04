// frontend/app.js
"use strict";

let API_URL = window.location.origin;
if (API_URL.startsWith("file://")) {
  API_URL = "http://localhost:3000";
}

const mensajeInput = document.getElementById("mensaje");
const enviarBtn = document.getElementById("enviarBtn");
const vozBtn = document.getElementById("vozBtn");
const results = document.getElementById("results");
const modoSelect = document.getElementById("modo");

function renderError(msg) {
  results.innerHTML = `
    <div class="err" style="color:red;">
      <span>✖</span>
      <span>${msg}</span>
    </div>`;
}

function renderOK(message, items) {
  const lis = (items || []).map((x) => `<p>🤖 ${x.texto}</p>`).join("");
  results.innerHTML = `
    <div class="result-box" style="margin-top:10px;">
      <strong>${message}</strong>
      <div style="margin-top:8px">${lis || "<em>Sin resultados</em>"}</div>
    </div>`;
}

// 👉 NUEVO: renderizar tabla tipo SQL
function renderTable(message, rows) {
  if (!rows || !rows.length) {
    renderError("No hay filas para mostrar.");
    return;
  }

  const cols = Object.keys(rows[0]); // nombres de columnas

  const headerHtml = cols.map((c) => `<th>${c}</th>`).join("");
  const bodyHtml = rows
    .map(
      (row) =>
        `<tr>${cols
          .map((c) => `<td>${row[c] !== null ? row[c] : ""}</td>`)
          .join("")}</tr>`
    )
    .join("");

  results.innerHTML = `
    <div class="result-box" style="margin-top:10px;">
      <strong>${message}</strong>
      <div style="margin-top:8px; overflow-x:auto;">
        <table class="tabla-sql">
          <thead>
            <tr>${headerHtml}</tr>
          </thead>
          <tbody>
            ${bodyHtml}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function enviarPregunta() {
  const pregunta = (mensajeInput.value || "").trim();
  if (!pregunta) return;

  const modo = modoSelect.value; // "bd" o "ia"
  const endpoint = modo === "bd" ? "/api/preguntas" : "/api/ia";

  try {
    const res = await fetch(`${API_URL}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pregunta,
        usuario: "2001",
      }),
    });

    if (!res.ok) throw new Error("Error en la petición");

    const data = await res.json();
    const msg = data.message || "Resultados:";
    const resultados = Array.isArray(data.resultados) ? data.resultados : [];
    const rows = Array.isArray(data.rows) ? data.rows : [];

    // Si es modo Base de Datos y hay filas, mostramos tabla
    if (modo === "bd" && rows.length > 0) {
      renderTable(msg, rows);
    } else if (resultados.length > 0) {
      renderOK(msg, resultados);
    } else {
      renderError(msg || "No se encontraron resultados.");
    }
  } catch (e) {
    console.error("❌ Error:", e.message);
    renderError("Error de conexión con el servidor.");
  }
}

// ==================== VOZ ====================
if ("webkitSpeechRecognition" in window) {
  const recognition = new webkitSpeechRecognition();
  recognition.lang = "es-ES";
  recognition.continuous = false;
  recognition.interimResults = false;

  vozBtn.addEventListener("click", () => {
    recognition.start();
    vozBtn.innerText = "🎤 Escuchando...";
  });

  recognition.onresult = (event) => {
    const texto = event.results[0][0].transcript;
    mensajeInput.value = texto;
    vozBtn.innerText = "🎤 Voz";
    enviarPregunta();
  };

  recognition.onerror = (event) => {
    console.error("Error de voz:", event.error);
    vozBtn.innerText = "🎤 Voz";
  };

  recognition.onend = () => {
    vozBtn.innerText = "🎤 Voz";
  };
} else {
  vozBtn.disabled = true;
  vozBtn.innerText = "🚫 Voz no soportada";
}

enviarBtn.addEventListener("click", enviarPregunta);
mensajeInput.addEventListener("keypress", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    enviarPregunta();
  }
});
