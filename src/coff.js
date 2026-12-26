"use strict";

// Renames undefined symbols in a static archive of COFF objects, in place.
// zig's linker has no working --wrap, and nothing else that compiling jobs on
// Windows needs can do this.

const HEADER_SIZE = 60;
const NAME_SIZE = 8; // longer names are stored elsewhere, and not supported here

/** The symbol table of the object at `start`, which may be in either COFF format. */
function symbolTable(archive, start) {
  const isBig = archive.readUInt32LE(start) === 0xffff0000;
  return isBig
    ? { offset: archive.readUInt32LE(start + 48), count: archive.readUInt32LE(start + 52), size: 20, big: true }
    : { offset: archive.readUInt32LE(start + 8), count: archive.readUInt32LE(start + 12), size: 18, big: false };
}

/** Renames in every object of `archive` (a Buffer). Names have at most 8 characters. */
function renameUndefinedSymbols(archive, names) {
  const field = (name) => {
    if (name.length > NAME_SIZE) throw new Error(`Symbol name '${name}' is too long`);
    return Buffer.from(name.padEnd(NAME_SIZE, "\0"), "latin1");
  };
  const renames = Object.entries(names).map(([from, to]) => [field(from), field(to)]);

  let member = "!<arch>\n".length;
  while (member + HEADER_SIZE <= archive.length) {
    const name = archive.toString("latin1", member, member + 16).trimEnd();
    const size = Number(archive.toString("latin1", member + 48, member + 58));
    const start = member + HEADER_SIZE;
    member = start + size + (size % 2);
    if (name === "/" || name === "//") continue; // the archive's own tables

    const table = symbolTable(archive, start);
    for (let i = 0; i < table.count; i++) {
      const symbol = start + table.offset + i * table.size;
      const section = table.big ? archive.readInt32LE(symbol + 12) : archive.readInt16LE(symbol + 12);
      if (section === 0) {
        const rename = renames.find(([from]) => archive.compare(from, 0, NAME_SIZE, symbol, symbol + NAME_SIZE) === 0);
        rename?.[1].copy(archive, symbol);
      }
      i += archive[symbol + table.size - 1]; // auxiliary records
    }
  }
}

module.exports = { renameUndefinedSymbols };
