const ALLOWED_ORIGIN = "https://cat-ellen.github.io";
const SHORTIO_DOMAIN = "jobsnap.link";

function response(statusCode, body, origin) {
  const headers = {
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin"
  };

  // Only the published GitHub Pages frontend is allowed to read function responses.
  if (origin === ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ALLOWED_ORIGIN;
  }

  return {
    statusCode,
    headers,
    body: body === "" ? "" : JSON.stringify(body)
  };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function validateOriginalUrl(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Please provide a valid job advertisement URL.");
  }

  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Please provide a valid job advertisement URL.");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Please provide a valid job advertisement URL.");
  }

  return parsed.href;
}

async function createShortIoLink(originalURL, apiKey) {
  if (!apiKey) throw new Error("SHORTIO_API_KEY is not configured.");

  const apiResponse = await fetch("https://api.short.io/links", {
    method: "POST",
    headers: {
      "Authorization": apiKey,
      "Accept": "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      allowDuplicates: false,
      originalURL,
      domain: SHORTIO_DOMAIN
    })
  });

  const data = await readJson(apiResponse);
  const shortUrl = data.secureShortURL || data.shortURL;

  if (!apiResponse.ok || !shortUrl) {
    throw new Error(
      data.message || data.error || `Short.io returned HTTP ${apiResponse.status}.`
    );
  }

  return shortUrl;
}

async function createTinyUrl(originalURL, token) {
  if (!token) throw new Error("TINYURL_API_TOKEN is not configured.");

  const apiResponse = await fetch("https://api.tinyurl.com/create", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      url: originalURL,
      domain: "tinyurl.com"
    })
  });

  const data = await readJson(apiResponse);
  const shortUrl = data.data?.tiny_url;

  if (!apiResponse.ok || !shortUrl) {
    throw new Error(
      data.errors?.[0]?.message || data.message || `TinyURL returned HTTP ${apiResponse.status}.`
    );
  }

  return shortUrl;
}

exports.handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";

  if (event.httpMethod === "OPTIONS") {
    if (origin && origin !== ALLOWED_ORIGIN) {
      return response(403, { error: "Origin not allowed." }, origin);
    }
    return response(204, "", origin);
  }

  if (origin && origin !== ALLOWED_ORIGIN) {
    return response(403, { error: "Origin not allowed." }, origin);
  }

  if (event.httpMethod !== "POST") {
    return response(405, { error: "Method not allowed." }, origin);
  }

  let originalURL;
  try {
    const payload = JSON.parse(event.body || "{}");
    originalURL = validateOriginalUrl(payload.url);
  } catch (error) {
    return response(400, { error: error.message || "Invalid request." }, origin);
  }

  let shortIoError;
  try {
    const shortUrl = await createShortIoLink(originalURL, process.env.SHORTIO_API_KEY);
    return response(200, { shortUrl, provider: "shortio" }, origin);
  } catch (error) {
    shortIoError = error;
    console.warn("Short.io failed; trying TinyURL fallback:", error.message);
  }

  try {
    const shortUrl = await createTinyUrl(originalURL, process.env.TINYURL_API_TOKEN);
    return response(200, { shortUrl, provider: "tinyurl" }, origin);
  } catch (tinyUrlError) {
    console.error("Both URL shorteners failed.", {
      shortio: shortIoError?.message,
      tinyurl: tinyUrlError.message
    });

    return response(502, {
      error: "Short.io and TinyURL were both unable to shorten this link. Please use the manual-entry option.",
      details: {
        shortio: shortIoError?.message || "Unknown Short.io error.",
        tinyurl: tinyUrlError.message
      }
    }, origin);
  }
};
