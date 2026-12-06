// Element-style symbols for the material tiles. Chemical symbols where the
// material has one, trade abbreviations otherwise.

const SYMBOLS: Record<string, string> = {
  // Metals
  copper: "Cu",
  aluminum: "Al",
  gold: "Au",
  silver: "Ag",
  platinum: "Pt",
  palladium: "Pd",
  nickel: "Ni",
  zinc: "Zn",
  tin: "Sn",
  lead: "Pb",
  "iron-ore": "Fe",
  "steel-hrc": "HRC",
  "lithium-carbonate": "Li",
  cobalt: "Co",
  titanium: "Ti",
  uranium: "U",
  tungsten: "W",
  magnesium: "Mg",
  molybdenum: "Mo",
  manganese: "Mn",
  chromium: "Cr",
  // Electronics
  "poly-silicon": "pSi",
  "si-wafer": "Si",
  "ndfeb-magnet": "NdFeB",
  "smco-magnet": "SmCo",
  "ferrite-core": "MnZn",
  "neodymium-oxide": "Nd",
  "dysprosium-oxide": "Dy",
  gallium: "Ga",
  indium: "In",
  germanium: "Ge",
  "tantalum-capacitor": "Ta",
  niobium: "Nb",
  "fused-silica": "SiO2",
  "gan-substrate": "GaN",
  "sic-substrate": "SiC",
  "fr4-pcb": "FR4",
  // Polymers
  rubber: "NR",
  hdpe: "HDPE",
  ldpe: "LDPE",
  pp: "PP",
  ps: "PS",
  "pvc-resin": "PVC",
  pet: "PET",
  "abs-resin": "ABS",
  "nylon-66": "PA66",
  polycarbonate: "PC",
  pmma: "PMMA",
  "epoxy-resin": "EP",
  "pla-filament": "PLA",
  "petg-filament": "PETG",
  // Construction
  lumber: "Lum",
  "portland-cement": "Cem",
  plywood: "Ply",
  osb: "OSB",
  drywall: "Gyp",
  "float-glass": "Gls",
  "construction-sand": "Snd",
  gravel: "Grv",
  brick: "Brk",
  "fiberglass-insulation": "Fbg",
  "foam-insulation": "Fom",
  rebar: "Reb",
  "pvc-pipe": "PVCp",
  "copper-pipe": "CuT",
  // Chemicals, energy and crops
  "crude-oil-wti": "WTI",
  "brent-crude": "Brt",
  "natural-gas": "CH4",
  ethanol: "EtOH",
  "heating-oil": "HO",
  gasoline: "RBOB",
  wheat: "Wht",
  corn: "Crn",
  cotton: "Ctn",
  sugar: "Sgr",
  coffee: "Cof",
  cocoa: "Coc",
  soybeans: "Soy",
  graphite: "C",
  "carbon-fiber": "CF",
  silicone: "PDMS",
  "sulfuric-acid": "H2SO4",
  "sodium-hydroxide": "NaOH",
};

/** The tile symbol for a material; materials added later get one from their name. */
export function symbolFor(id: string, name: string): string {
  const known = SYMBOLS[id];
  if (known) return known;
  const letters = name.replace(/[^A-Za-z]/g, "");
  return letters.charAt(0).toUpperCase() + letters.slice(1, 3).toLowerCase();
}

/** Splits a symbol so its digits can be set as subscripts (H2SO4 → H₂SO₄);
 *  trade codes such as FR4 and PA66 keep their digits on the line. */
export function symbolParts(symbol: string): { text: string; sub: boolean }[] {
  if (/^(FR4|PA66)$/.test(symbol)) return [{ text: symbol, sub: false }];
  return symbol
    .split(/(\d+)/)
    .filter(Boolean)
    .map((text) => ({ text, sub: /^\d+$/.test(text) }));
}
