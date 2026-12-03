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

  if (origin === ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ALLOWED_ORIGIN;
  }

  return {
    statusCode,
    headers,
    body: body === "" ? "" : JSON.stringify(body)
  };
}

async function readJson(apiResponse) {
  try {
    return await apiResponse.json();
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

async function createShortIoLink(originalURL) {
  const apiKey = process.env.SHORTIO_API_KEY;

  if (!apiKey) {
    throw new Error("SHORTIO_API_KEY is not configured in Netlify.");
  }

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
      data.message ||
      data.error ||
      `Short.io returned HTTP ${apiResponse.status}.`
    );
  }

  return shortUrl;
}

async function createTinyUrl(originalURL) {
  const token = process.env.TINYURL_API_TOKEN;

  if (!token) {
    throw new Error("TINYURL_API_TOKEN is not configured in Netlify.");
  }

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
      data.errors?.[0]?.message ||
      data.message ||
      `TinyURL returned HTTP ${apiResponse.status}.`
    );
  }

  return shortUrl;
}

exports.handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";

  if (event.httpMethod === "OPTIONS") {
    if (origin && origin !== ALLOWED_ORIGIN) {
      return response(403, {
        error: "Origin not allowed."
      }, origin);
    }

    return response(204, "", origin);
  }

  if (origin && origin !== ALLOWED_ORIGIN) {
    return response(403, {
      error: "Origin not allowed."
    }, origin);
  }

  if (event.httpMethod !== "POST") {
    return response(405, {
      error: "Method not allowed."
    }, origin);
  }

  let originalURL;
  let provider;

  try {
    const payload = JSON.parse(event.body || "{}");

    originalURL = validateOriginalUrl(payload.url);
    provider = payload.provider || "tinyurl";

    if (!["tinyurl", "shortio"].includes(provider)) {
      throw new Error("Unsupported shortening provider.");
    }

  } catch (error) {
    return response(400, {
      error: error.message || "Invalid request."
    }, origin);
  }

  try {
    const shortUrl = provider === "shortio"
      ? await createShortIoLink(originalURL)
      : await createTinyUrl(originalURL);

    return response(200, {
      shortUrl,
      provider
    }, origin);

  } catch (error) {
    console.error(
      `${provider} URL shortening failed:`,
      error.message
    );

    return response(502, {
      error: error.message ||
        `${provider} could not shorten this link.`,
      provider
    }, origin);
  }
};
