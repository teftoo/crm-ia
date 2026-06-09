const express = require("express");
const mysql = require("mysql");
const bodyParser = require("body-parser");
const cors = require("cors");
const axios = require("axios");
const path = require("path");

const app = express();
const port = 3000;

// ══════════════════════════════════════════
//  CONTEXTO IA - CRM Productos
// ══════════════════════════════════════════
const CONTEXTO_CRM = `
Eres un asistente virtual experto en gestión de productos para un CRM.
Empresa: CRM Inteligente.
Tu función: ayudar al usuario a consultar, filtrar y gestionar productos.

TABLA productos:
  id_producto, producto, categoria, descripcion, imagen, estado, precio

Puedes:
- Mostrar todos los productos
- Filtrar por precio (ej: precio > 10)
- Filtrar por categoría (ej: categoría = teléfonos)
- Actualizar precios (+10%)
- Eliminar por id

Si la pregunta no es sobre productos o el CRM, responde amablemente 
que solo puedes ayudar con temas del sistema de productos.
`;

// ══════════════════════════════════════════
//  MIDDLEWARE
// ══════════════════════════════════════════
app.use(bodyParser.json());
app.use(cors());
app.use(express.static(path.join(__dirname, "public")));

// ══════════════════════════════════════════
//  BASE DE DATOS
// ══════════════════════════════════════════
const dbConnection = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "1234",
  database: "crm",
  port: "3306",
});

dbConnection.connect((err) => {
  if (err) {
    console.error("❌ Error al conectar a la base de datos:", err);
    return;
  }
  console.log("✅ Conexión a MySQL establecida");
});

// ══════════════════════════════════════════
//  LOGIN
// ══════════════════════════════════════════
app.post("/api/login", (req, res) => {
  const { usuario, password } = req.body;
  if (!usuario || !password) {
    return res.status(400).json({ error: "Usuario y contraseña requeridos" });
  }
  // NOTA: En producción usa contraseñas hasheadas (bcrypt)
  const query = "SELECT * FROM usuario WHERE (user=? OR email=?) AND password=?";
  dbConnection.query(query, [usuario, usuario, password], (error, results) => {
    if (error) return res.status(500).json({ error: error.message });
    if (results.length === 0) return res.status(401).json({ error: "Credenciales incorrectas" });
    res.status(200).json({ ok: true, usuario: results[0] });
  });
});

// ══════════════════════════════════════════
//  PRODUCTOS - CRUD COMPLETO
// ══════════════════════════════════════════

// GET todos los productos
app.get("/api/productos", (req, res) => {
  dbConnection.query("SELECT * FROM productos ORDER BY id_producto DESC", (error, results) => {
    if (error) return res.status(500).json({ error: error.message });
    res.status(200).json(results);
  });
});

// GET producto por ID
app.get("/api/productos/:id", (req, res) => {
  dbConnection.query(
    "SELECT * FROM productos WHERE id_producto = ?",
    [req.params.id],
    (error, results) => {
      if (error) return res.status(500).json({ error: error.message });
      if (results.length === 0) return res.status(404).json({ error: "Producto no encontrado" });
      res.status(200).json(results[0]);
    }
  );
});

// POST crear producto
app.post("/api/productos", (req, res) => {
  const { producto, categoria, descripcion, imagen, estado, precio } = req.body;
  if (!producto || !precio) {
    return res.status(400).json({ error: "Producto y precio son requeridos" });
  }
  const query =
    "INSERT INTO productos (producto, categoria, descripcion, imagen, estado, precio) VALUES (?, ?, ?, ?, ?, ?)";
  dbConnection.query(
    query,
    [producto, categoria || "", descripcion || "", imagen || "", estado || "Activo", precio],
    (error, results) => {
      if (error) return res.status(500).json({ error: error.message });
      res.status(201).json({ ok: true, id: results.insertId, message: "Producto creado correctamente" });
    }
  );
});

// PUT actualizar producto
app.put("/api/productos/:id", (req, res) => {
  const { producto, categoria, descripcion, imagen, estado, precio } = req.body;
  const query =
    "UPDATE productos SET producto=?, categoria=?, descripcion=?, imagen=?, estado=?, precio=? WHERE id_producto=?";
  dbConnection.query(
    query,
    [producto, categoria, descripcion, imagen, estado, precio, req.params.id],
    (error, results) => {
      if (error) return res.status(500).json({ error: error.message });
      if (results.affectedRows === 0) return res.status(404).json({ error: "Producto no encontrado" });
      res.status(200).json({ ok: true, message: "Producto actualizado correctamente" });
    }
  );
});

// DELETE eliminar producto
app.delete("/api/productos/:id", (req, res) => {
  dbConnection.query(
    "DELETE FROM productos WHERE id_producto = ?",
    [req.params.id],
    (error, results) => {
      if (error) return res.status(500).json({ error: error.message });
      if (results.affectedRows === 0) return res.status(404).json({ error: "Producto no encontrado" });
      res.status(200).json({ ok: true, message: "Producto eliminado correctamente" });
    }
  );
});

// PUT actualizar todos los precios +10%
app.put("/api/productos-precio-masivo", (req, res) => {
  const { porcentaje } = req.body;
  const pct = parseFloat(porcentaje) || 10;
  const factor = 1 + pct / 100;
  dbConnection.query(
    "UPDATE productos SET precio = ROUND(precio * ?, 2)",
    [factor],
    (error, results) => {
      if (error) return res.status(500).json({ error: error.message });
      res.status(200).json({
        ok: true,
        message: `Precios actualizados +${pct}%`,
        afectados: results.affectedRows,
      });
    }
  );
});

// ══════════════════════════════════════════
//  CHATBOT IA — Consulta en lenguaje natural
//  Genera SQL con Ollama y lo ejecuta
// ══════════════════════════════════════════
app.post("/api/query-productos", async (req, res) => {
  try {
    const { pregunta } = req.body;
    if (!pregunta) return res.status(400).json({ error: "Debe enviar una pregunta" });

    const prompt = `
Eres un traductor experto de lenguaje natural a SQL para MySQL.

TABLA:
productos(id_producto, producto, categoria, descripcion, imagen, estado, precio)

REGLAS ESTRICTAS:
1. SOLO generar consultas SELECT, UPDATE o DELETE según lo pida el usuario.
2. Si pide "actualizar precios +10%": UPDATE productos SET precio = ROUND(precio * 1.10, 2);
3. Si pide "eliminar por id X": DELETE FROM productos WHERE id_producto = X;
4. Si pide "seleccionar/ver/mostrar": SELECT ...
5. Devuelve ÚNICAMENTE el SQL. Sin explicaciones. Sin \`\`\`

Ejemplos:
Pregunta: Muéstrame todos los productos
SQL: SELECT id_producto, producto, categoria, descripcion, imagen, estado, precio FROM productos;

Pregunta: Productos con precio mayor a 10
SQL: SELECT * FROM productos WHERE precio > 10;

Pregunta: Productos de la categoría teléfonos
SQL: SELECT * FROM productos WHERE LOWER(categoria) = 'teléfonos';

Pregunta: Actualiza todos los precios un 10%
SQL: UPDATE productos SET precio = ROUND(precio * 1.10, 2);

Pregunta: Elimina el producto con id 3
SQL: DELETE FROM productos WHERE id_producto = 3;

Pregunta usuario: ${pregunta}
SQL:
`;

    const ollamaResponse = await axios.post(
      "http://127.0.0.1:11434/api/generate",
      { model: "llama3.2", prompt, stream: false }
    );

    let sql = ollamaResponse.data.response
      .trim()
      .replace(/```sql/gi, "")
      .replace(/```/g, "")
      .trim();

    console.log("🔷 SQL generado:", sql);

    const sqlUpper = sql.toUpperCase();
    const esSelect = sqlUpper.startsWith("SELECT");
    const esUpdate = sqlUpper.startsWith("UPDATE");
    const esDelete = sqlUpper.startsWith("DELETE");
// Permitir DELETE explícitamente
    if (!esSelect && !esUpdate && !esDelete) {
      return res.status(400).json({ error: "Solo se permiten SELECT, UPDATE o DELETE", sql });
    }

    // Bloquear DROP, TRUNCATE, INSERT
    if (sqlUpper.includes("DROP") || sqlUpper.includes("TRUNCATE")) {
      return res.status(400).json({ error: "Operación no permitida", sql });
    }

    dbConnection.query(sql, (error, results) => {
      if (error) return res.status(500).json({ error: error.message, sql });

      if (esSelect) {
        res.json({ pregunta, sql, total: results.length, datos: results });
      } else {
        res.json({ pregunta, sql, afectados: results.affectedRows, mensaje: "Operación ejecutada correctamente" });
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ══════════════════════════════════════════
//  CHATBOT IA — Conversación general
// ══════════════════════════════════════════
app.post("/api/chat", async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: "Prompt requerido" });

    const promptConContexto = `${CONTEXTO_CRM}\nPregunta: ${prompt}`;

    const ollamaResponse = await axios.post(
      "http://127.0.0.1:11434/api/generate",
      { model: "llama3.2", prompt: promptConContexto, stream: true },
      { responseType: "stream" }
    );

    let result = "";
    ollamaResponse.data.on("data", (chunk) => {
      const lines = chunk.toString().split("\n").filter(Boolean);
      for (const line of lines) {
        try {
          const json = JSON.parse(line);
          if (json.response) result += json.response;
        } catch (e) {}
      }
    });
    ollamaResponse.data.on("end", () => res.json({ respuesta: result.trim() }));
    ollamaResponse.data.on("error", (err) => res.status(500).json({ error: err.message }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ══════════════════════════════════════════
//  INICIO
// ══════════════════════════════════════════
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

app.listen(port, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${port}`);
});