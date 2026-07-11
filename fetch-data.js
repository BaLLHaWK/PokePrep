import fetch from 'node-fetch';
import fs from 'fs';

const SHOWDOWN_BASE = 'https://play.pokemonshowdown.com/data';

const GEN_CUTOFFS = {
  1: 151,
  2: 251,
  3: 386,
  4: 493,
  5: 649,
  6: 721,
  7: 809,
  8: 905,
  9: 9999
};

const FIELDS_TO_REMOVE = ['tier', 'eggGroups', 'natDexTier'];

async function fetchJSON(url) {
  console.log('Fetching: ' + url);
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch ' + url + ': ' + res.status);
  return res.json();
}

async function fetchAbilities(url) {
  console.log('Fetching: ' + url);
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch ' + url + ': ' + res.status);
  const text = await res.text();

  const abilities = {};
  const exportMarker = 'exports.BattleAbilities = {';
  const startIdx = text.indexOf(exportMarker);
  if (startIdx === -1) {
    console.log('WARNING: Could not find exports.BattleAbilities marker');
    return abilities;
  }

  let pos = startIdx + exportMarker.length;
  const end = text.length;

  while (pos < end) {
    // Skip whitespace and commas between entries
    while (pos < end && /[,\s]/.test(text[pos])) pos++;
    // End of the main object
    if (text[pos] === '}') break;

    // Read the key
    let keyStart = pos;
    while (pos < end && /[\w]/.test(text[pos])) pos++;
    const key = text.slice(keyStart, pos);
    if (!key) break;

    // Expect ':' then '{'
    if (text[pos] !== ':') break;
    pos++;
    if (text[pos] !== '{') break;

    // Walk braces to find matching close, respecting strings and escapes
    let depth = 0;
    const bodyStart = pos;
    let inString = false;
    let stringChar = '';
    let escaped = false;

    for (; pos < end; pos++) {
      const ch = text[pos];
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (inString) {
        if (ch === stringChar) inString = false;
        continue;
      }
      if (ch === '"' || ch === "'") { inString = true; stringChar = ch; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) { pos++; break; }
      }
    }

    const body = text.slice(bodyStart, pos);

    // Extract the scalar fields we care about
    const entry = {};
    const nameMatch = body.match(/name:"((?:[^"\\]|\\.)*)"/);
    if (nameMatch) entry.name = nameMatch[1].replace(/\\"/g, '"');
    const numMatch = body.match(/num:(-?\d+)/);
    if (numMatch) entry.num = parseInt(numMatch[1]);
    const ratingMatch = body.match(/rating:([\d.]+)/);
    if (ratingMatch) entry.rating = parseFloat(ratingMatch[1]);
    const descMatch = body.match(/(?:^|[,{])desc:"((?:[^"\\]|\\.)*)"/);
    if (descMatch) entry.desc = descMatch[1].replace(/\\"/g, '"');
    const shortDescMatch = body.match(/shortDesc:"((?:[^"\\]|\\.)*)"/);
    if (shortDescMatch) entry.shortDesc = shortDescMatch[1].replace(/\\"/g, '"');
    const nsMatch = body.match(/isNonstandard:"([^"]+)"/);
    if (nsMatch) entry.isNonstandard = nsMatch[1];

    if (entry.name) abilities[key] = entry;
  }

  return abilities;
}

function cleanPokemon(entry) {
  const cleaned = Object.assign({}, entry);
  FIELDS_TO_REMOVE.forEach(function(field) { delete cleaned[field]; });
  return cleaned;
}

function createDirs() {
  const dirs = ['data/pokemon', 'data/moves', 'data/abilities', 'data/formats', 'data/learnsets'];
  dirs.forEach(function(dir) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      console.log('Created directory: ' + dir);
    }
  });
}

async function buildPokemonByGen(pokedex) {
  const entries = Object.entries(GEN_CUTOFFS);
  for (let i = 0; i < entries.length; i++) {
    const gen = entries[i][0];
    const maxNum = entries[i][1];
    const genPokemon = {};
    const monEntries = Object.entries(pokedex);
    for (let j = 0; j < monEntries.length; j++) {
      const key = monEntries[j][0];
      const mon = monEntries[j][1];
      if (mon.num > 0 && mon.num <= maxNum) {
        genPokemon[key] = cleanPokemon(mon);
      }
    }
    const outputPath = 'data/pokemon/gen' + gen + '.json';
    fs.writeFileSync(outputPath, JSON.stringify(genPokemon, null, 2));
    console.log('Written: ' + outputPath + ' (' + Object.keys(genPokemon).length + ' Pokemon)');
  }
}

async function main() {
  try {
    console.log('Starting Pokemon data fetch...\n');
    createDirs();

    const pokedex = await fetchJSON(SHOWDOWN_BASE + '/pokedex.json');
    const moves = await fetchJSON(SHOWDOWN_BASE + '/moves.json');
    const learnsets = await fetchJSON(SHOWDOWN_BASE + '/learnsets.json');
    const abilities = await fetchAbilities(SHOWDOWN_BASE + '/abilities.js');

    await buildPokemonByGen(pokedex);

    fs.writeFileSync('data/moves/moves.json', JSON.stringify(moves, null, 2));
    console.log('Written: data/moves/moves.json (' + Object.keys(moves).length + ' moves)');

    fs.writeFileSync('data/abilities/abilities.json', JSON.stringify(abilities, null, 2));
    console.log('Written: data/abilities/abilities.json (' + Object.keys(abilities).length + ' abilities)');

    fs.writeFileSync('data/learnsets/learnsets.json', JSON.stringify(learnsets, null, 2));
    console.log('Written: data/learnsets/learnsets.json');

    const championsFormat = {
      name: "Pokemon Champions",
      description: "Pokemon Champions format with its own move and ruleset distinctions",
      restrictions: [],
      bannedMoves: [],
      notes: "To be populated with Champions-specific rules"
    };
    fs.writeFileSync('data/formats/champions.json', JSON.stringify(championsFormat, null, 2));
    console.log('Written: data/formats/champions.json');

    console.log('\nAll done! Data files generated successfully.');
  } catch (err) {
    console.error('Error: ' + err.message);
    process.exit(1);
  }
}

main();
