import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { safeWebUrl } from "./public/seo.mjs";

const nonPublic = new BlockList();
const MAX_HTML_HEAD_LENGTH = 512_000;
const MAX_REDIRECTS = 4;
const REQUEST_TIMEOUT_MS = 8000;
const languageHeaders = new Map([
  ["en", "en-US,en;q=0.9"],
  ["km", "km-KH,km;q=0.9"],
  ["auto", ""],
]);

for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
]) {
  nonPublic.addSubnet(network, bits, "ipv4");
}

function validateUrl(value) {
  const normalized = typeof value === "string" && value.length <= 4096 && safeWebUrl(value);
  if (!normalized) throw new Error("Enter a valid HTTP or HTTPS URL.");
  const url = new URL(normalized);
  if (url.port || url.hostname.startsWith("[") || !url.hostname.includes(".")) {
    throw new Error("Use a public website on a standard HTTP or HTTPS port.");
  }
  return url;
}

async function publicAddress(hostname) {
  const addresses =
    isIP(hostname) === 4
      ? [hostname]
      : (await lookup(hostname, { family: 4, all: true })).map((result) => result.address);
  if (!addresses.length || addresses.some((address) => nonPublic.check(address, "ipv4"))) {
    throw new Error("Use a public website address.");
  }
  return addresses[0];
}

function findHeadEnd(html) {
  // Ignore markup inside comments and raw text before looking for the body.
  const boundaries =
    /<!--[\s\S]*?(?:-->|$)|<(script|style|template|title)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<\/head\s*>|<body[\s>]/gi;
  for (const match of html.matchAll(boundaries)) {
    if (!match[1] && !match[0].startsWith("<!--")) return match.index;
  }
  return -1;
}

function requestHtmlHead(url, address, signal, acceptLanguage) {
  return new Promise((resolve, reject) => {
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(
      url,
      {
        agent: false,
        family: 4,
        autoSelectFamily: false,
        // Reuse the validated IP so the connection cannot resolve a different address.
        lookup: (_host, _options, callback) => callback(null, address, 4),
        signal,
        headers: {
          Accept: "text/html, application/xhtml+xml",
          ...(acceptLanguage && { "Accept-Language": acceptLanguage }),
          "User-Agent": "SEO-Preview-Studio/1.0",
        },
      },
      (response) => {
        response.on("error", reject);
        if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
          resolve({ redirect: response.headers.location });
          response.destroy();
          return;
        }
        if (
          response.statusCode < 200 ||
          response.statusCode >= 300 ||
          !/^(text\/html|application\/xhtml\+xml)\b/i.test(response.headers["content-type"] || "")
        ) {
          reject(new Error("The website did not return a readable HTML page."));
          response.destroy();
          return;
        }

        response.setEncoding("utf8");
        let header = "";
        response.on("data", (chunk) => {
          header = (header + chunk).slice(0, MAX_HTML_HEAD_LENGTH);
          const headEnd = findHeadEnd(header);
          if (headEnd !== -1 || header.length >= MAX_HTML_HEAD_LENGTH) {
            resolve({ header: headEnd === -1 ? header : header.slice(0, headEnd) });
            response.destroy();
          }
        });
        response.on("end", () => resolve({ header }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function decodeText(text = "") {
  const named = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    hellip: "…",
  };
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
      const key = entity.toLowerCase();
      if (!key.startsWith("#")) return Object.hasOwn(named, key) ? named[key] : match;
      const number = key.startsWith("#x")
        ? Number.parseInt(key.slice(2), 16)
        : Number(key.slice(1));
      return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff)
        ? String.fromCodePoint(number)
        : "�";
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4096);
}

export function extractMetadata(html, source) {
  const headEnd = findHeadEnd(html);
  const headMarkup = headEnd === -1 ? html : html.slice(0, headEnd);
  const head = headMarkup.replace(
    /<!--[\s\S]*?(?:-->|$)|<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
    "",
  );
  const titleElement = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i;
  const pageTitle = head.match(titleElement)?.[1];
  const metadataMarkup = head.replace(titleElement, "");
  const values = new Map();
  let canonical = "";
  for (const [tag, type] of metadataMarkup.matchAll(
    /<(meta|link)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi,
  )) {
    const attributes = Object.create(null);
    for (const match of tag.matchAll(
      /([^\s=<>/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g,
    )) {
      attributes[match[1].toLowerCase()] = decodeText(match[2] ?? match[3] ?? match[4]);
    }
    const key = (attributes.property || attributes.name || "").toLowerCase();
    if (type.toLowerCase() === "meta" && key && attributes.content && !values.has(key)) {
      values.set(key, attributes.content);
    }
    if (
      type.toLowerCase() === "link" &&
      attributes.rel?.toLowerCase().split(/\s+/).includes("canonical")
    ) {
      canonical ||= attributes.href || "";
    }
  }
  const resolve = (value) => {
    if (!value) return "";
    try {
      return safeWebUrl(new URL(value, source).href);
    } catch {
      return "";
    }
  };
  return {
    title: decodeText(pageTitle) || values.get("og:title") || values.get("twitter:title") || "",
    description:
      values.get("description") ||
      values.get("og:description") ||
      values.get("twitter:description") ||
      "",
    url: resolve(canonical) || resolve(values.get("og:url")) || source,
    siteName: values.get("og:site_name") || "",
    image:
      resolve(values.get("og:image:secure_url")) ||
      resolve(values.get("og:image")) ||
      resolve(values.get("twitter:image")),
    date: (values.get("article:published_time") || "").match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "",
  };
}

export async function importMetadata(input, language = "en") {
  if (!languageHeaders.has(language)) {
    throw new Error("Choose a supported import language.");
  }

  const acceptLanguage = languageHeaders.get(language);
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let url = validateUrl(input);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    let address;
    try {
      address = await publicAddress(url.hostname);
    } catch (error) {
      if (!error.code) throw error;
      throw new Error("Could not resolve the public website address.");
    }
    let result;
    try {
      result = await requestHtmlHead(url, address, signal, acceptLanguage);
    } catch (error) {
      if (!error.code) throw error;
      if (error.code === "ABORT_ERR") {
        throw new Error("The website took too long to respond. Try again in a moment.");
      }
      throw new Error("Could not reach the website. It may block metadata requests.");
    }
    if (!result.redirect) {
      return { source: url.href, snippet: extractMetadata(result.header, url.href) };
    }
    try {
      url = validateUrl(new URL(result.redirect, url).href);
    } catch {
      throw new Error("The website redirected to an unsupported address.");
    }
  }
  throw new Error("The website redirected too many times.");
}
