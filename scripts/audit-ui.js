const fs = require("fs");

const html = fs.readFileSync("public/index.html", "utf8");
const js = fs.readFileSync("public/app.js", "utf8");

const delegatedAttributes = [
  "data-close-modal",
  "data-filter",
  "data-action",
  "data-info-action",
  "data-friend-action",
  "data-clear-reply",
  "data-clear-composer",
  "data-remove-attachment"
];

const buttonTags = [...html.matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);
const missing = [];

for (const tag of buttonTags) {
  const id = tag.match(/\bid="([^"]+)"/)?.[1];
  const type = tag.match(/\btype="([^"]+)"/)?.[1] || "submit";
  const delegated = delegatedAttributes.some((attribute) => tag.includes(attribute));
  const hasListener = id ? js.includes(`els.${id}.addEventListener`) || js.includes(`#${id}`) : false;

  if (type === "submit" || delegated || hasListener) continue;
  missing.push(tag);
}

if (missing.length) {
  console.error("Buttons without an obvious handler:");
  for (const tag of missing) console.error(`- ${tag}`);
  process.exit(1);
}

console.log(`UI audit passed (${buttonTags.length} static buttons checked).`);
