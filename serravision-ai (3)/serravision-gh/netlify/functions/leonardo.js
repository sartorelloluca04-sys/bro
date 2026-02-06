exports.handler = async (event) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };

  if (event.httpMethod === "OPTIONS") return { statusCode: 200, headers, body: "" };
  if (event.httpMethod !== "POST") return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };

  let body;
  try { body = JSON.parse(event.body); } catch { return { statusCode: 400, headers, body: JSON.stringify({ error: "Invalid JSON" }) }; }

  const { action, apiKey, payload } = body;
  if (!apiKey) return { statusCode: 400, headers, body: JSON.stringify({ error: "API key required" }) };

  const BASE = "https://cloud.leonardo.ai/api/rest/v1";
  const auth = { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${apiKey}` };

  try {
    // ── Test API Key ──
    if (action === "me") {
      const r = await fetch(`${BASE}/me`, { headers: auth });
      const d = await r.json();
      if (!r.ok) return { statusCode: r.status, headers, body: JSON.stringify({ error: d }) };
      return { statusCode: 200, headers, body: JSON.stringify(d) };
    }

    // ── Get presigned URL for init image ──
    if (action === "init-image") {
      const r = await fetch(`${BASE}/init-image`, { method: "POST", headers: auth, body: JSON.stringify({ extension: payload.extension }) });
      const d = await r.json();
      if (!r.ok) return { statusCode: r.status, headers, body: JSON.stringify({ error: d }) };
      return { statusCode: 200, headers, body: JSON.stringify(d) };
    }

    // ── Upload file to S3 presigned URL ──
    if (action === "s3-upload") {
      const { url, fields, fileBase64, extension } = payload;
      const parsedFields = typeof fields === "string" ? JSON.parse(fields) : fields;

      // Build multipart form
      const boundary = "----Boundary" + Math.random().toString(36).slice(2);
      let parts = [];
      for (const [k, v] of Object.entries(parsedFields)) {
        parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
      }

      const bin = Buffer.from(fileBase64, "base64");
      const fileHeader = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="image.${extension}"\r\nContent-Type: image/${extension === "jpg" ? "jpeg" : extension}\r\n\r\n`;
      const fileFooter = `\r\n--${boundary}--\r\n`;

      const textBuf = Buffer.from(parts.join("") + fileHeader, "utf-8");
      const footBuf = Buffer.from(fileFooter, "utf-8");
      const combined = Buffer.concat([textBuf, bin, footBuf]);

      const s3r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
        body: combined,
      });

      if (s3r.ok || s3r.status === 204) {
        return { statusCode: 200, headers, body: JSON.stringify({ success: true }) };
      }
      const errTxt = await s3r.text().catch(() => "");
      return { statusCode: s3r.status, headers, body: JSON.stringify({ error: "S3 upload failed", details: errTxt.slice(0, 500) }) };
    }

    // ── Create generation ──
    if (action === "generate") {
      const r = await fetch(`${BASE}/generations`, { method: "POST", headers: auth, body: JSON.stringify(payload) });
      const d = await r.json();
      if (!r.ok) return { statusCode: r.status, headers, body: JSON.stringify({ error: d }) };
      return { statusCode: 200, headers, body: JSON.stringify(d) };
    }

    // ── Poll generation ──
    if (action === "poll") {
      const r = await fetch(`${BASE}/generations/${payload.generationId}`, { headers: auth });
      const d = await r.json();
      if (!r.ok) return { statusCode: r.status, headers, body: JSON.stringify({ error: d }) };
      return { statusCode: 200, headers, body: JSON.stringify(d) };
    }

    return { statusCode: 400, headers, body: JSON.stringify({ error: `Unknown action: ${action}` }) };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
