"use strict";

const {
  spawn,
  join,
  SharedInt,
  SharedArrayBuffer,
  SharedString,
  SharedMutex,
} = require("../build/Release/threaded.node");

async function main() {
  console.log("threaded example");

  const counter = new SharedInt(0);
  const buffer = new SharedArrayBuffer(8);
  const text = new SharedString("start");
  const mutex = new SharedMutex();

  const handles = [spawn(counter, mutex), spawn(buffer, mutex), spawn(text, mutex)];

  await join(handles);

  counter.add(1);
  buffer.write(0, new Uint8Array([0x7F]), 1);
  text.set(`${text.get()} [ready]`);

  console.log(`counter: ${counter.get()}`);
  console.log(`buffer[0]: ${buffer.read(0, 1)[0]}`);
  console.log(`text: ${text.get()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});