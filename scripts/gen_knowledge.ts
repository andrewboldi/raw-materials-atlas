#!/usr/bin/env npx tsx
/**
 * Knowledge sheet generator for Raw Materials Atlas.
 *
 * Reads seed/materials.json and generates a Markdown knowledge sheet per material
 * using the Claude API. Output goes to materials/<id>.md.
 *
 * Usage:
 *   ANTHROPIC_API_KEY=sk-... npx tsx scripts/gen_knowledge.ts
 *   ANTHROPIC_API_KEY=sk-... npx tsx scripts/gen_knowledge.ts copper aluminum
 *
 * Requires: @anthropic-ai/sdk (install via `pnpm add -D @anthropic-ai/sdk`)
 */

import Anthropic from "@anthropic-ai/sdk";
import * as fs from "fs";
import * as path from "path";

const CONCURRENCY = 5;
const MODEL = "claude-sonnet-4-20250514";
const MAX_TOKENS = 2048;

interface SeedMaterial {
  id: string;
  name: string;
  category: string;
  unit: string;
}

interface SeedFile {
  materials: SeedMaterial[];
}

function buildPrompt(mat: SeedMaterial): string {
  return `Write a concise reference sheet for the raw material "${mat.name}" (category: ${mat.category}, unit: ${mat.unit}).

Output format: a Markdown file with YAML front-matter followed by prose sections.

Front-matter fields (use real data; omit fields you cannot confidently fill):
- id: ${mat.id}
- name: ${mat.name}
- density_g_cm3: (number)
- melting_c: (number, °C)
- boiling_c: (number, °C, if applicable)
- youngs_modulus_gpa: (number, if applicable)
- tensile_strength_mpa: (number, if applicable)
- electrical_conductivity_ms_m: (number, if applicable)
- thermal_conductivity_w_mk: (number, if applicable)
- common_grades: [list of common grades/alloys]

Prose sections (use ## headers):
1. **Overview** — 2-3 sentences: what it is, primary uses, global production scale.
2. **Common Forms & Grades** — bullet list of commercially available forms.
3. **Major Producers** — top 3-5 countries or companies.
4. **Applications** — 4-6 bullet points with specific company/product examples where possible (e.g., "Tesla 4680 cells use nickel-rich cathodes").
5. **Substitutes** — what can replace it and when.
6. **Supply Chain Risks** — geopolitical, environmental, or scarcity risks in 2-3 sentences.
7. **References** — 2-4 real URLs (Wikipedia, USGS MCS, industry sources).

Keep total length under 500 words (excluding front-matter). Be factual; no speculation.
Output ONLY the Markdown file content, starting with \`---\`.`;
}

async function generateSheet(
  client: Anthropic,
  mat: SeedMaterial,
  outDir: string,
): Promise<{ id: string; ok: boolean; error?: string }> {
  const outPath = path.join(outDir, `${mat.id}.md`);
  if (fs.existsSync(outPath)) {
    return { id: mat.id, ok: true };
  }
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      messages: [{ role: "user", content: buildPrompt(mat) }],
    });
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    fs.writeFileSync(outPath, text, "utf-8");
    console.log(`  ✓ ${mat.id}`);
    return { id: mat.id, ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`  ✗ ${mat.id}: ${msg}`);
    return { id: mat.id, ok: false, error: msg };
  }
}

async function processBatch(
  client: Anthropic,
  batch: SeedMaterial[],
  outDir: string,
): Promise<{ id: string; ok: boolean; error?: string }[]> {
  return Promise.all(batch.map((m) => generateSheet(client, m, outDir)));
}

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("Error: ANTHROPIC_API_KEY environment variable is required.");
    process.exit(1);
  }

  const seedPath = path.resolve(__dirname, "../seed/materials.json");
  if (!fs.existsSync(seedPath)) {
    console.error(`Seed file not found: ${seedPath}`);
    process.exit(1);
  }

  const seed: SeedFile = JSON.parse(fs.readFileSync(seedPath, "utf-8"));
  const filterIds = process.argv.slice(2);
  const materials =
    filterIds.length > 0
      ? seed.materials.filter((m) => filterIds.includes(m.id))
      : seed.materials;

  if (materials.length === 0) {
    console.error("No materials to process.");
    process.exit(1);
  }

  const outDir = path.resolve(__dirname, "../materials");
  fs.mkdirSync(outDir, { recursive: true });

  const client = new Anthropic({ apiKey });
  console.log(
    `Generating knowledge sheets for ${materials.length} materials (concurrency: ${CONCURRENCY})...`,
  );

  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (let i = 0; i < materials.length; i += CONCURRENCY) {
    const batch = materials.slice(i, i + CONCURRENCY);
    console.log(
      `Batch ${Math.floor(i / CONCURRENCY) + 1}/${Math.ceil(materials.length / CONCURRENCY)}`,
    );
    const batchResults = await processBatch(client, batch, outDir);
    results.push(...batchResults);
  }

  const ok = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nDone: ${ok} generated, ${failed} failed.`);
  if (failed > 0) {
    console.log("Failed:");
    for (const r of results.filter((r) => !r.ok)) {
      console.log(`  ${r.id}: ${r.error}`);
    }
    process.exit(1);
  }
}

main();
