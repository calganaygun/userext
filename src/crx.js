import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ensureDir } from "./files.js";

const CRX3_MAGIC = Buffer.from("Cr24");
const CRX3_VERSION = 3;
const SIGNED_DATA_CONTEXT = Buffer.from("CRX3 SignedData\u0000");

export async function createCrx(zipPath, crxPath, privateKeyPath) {
  const [zip, privatePem] = await Promise.all([
    fs.readFile(zipPath),
    fs.readFile(privateKeyPath, "utf8")
  ]);
  const privateKey = crypto.createPrivateKey(privatePem);
  const publicKey = crypto.createPublicKey(privateKey).export({
    type: "spki",
    format: "der"
  });

  const signedHeaderData = message([
    fieldBytes(1, extensionIdBytes(publicKey))
  ]);
  const signedHeaderLength = uint32le(signedHeaderData.length);
  const signature = crypto.sign(
    "sha256",
    Buffer.concat([SIGNED_DATA_CONTEXT, signedHeaderLength, signedHeaderData, zip]),
    privateKey
  );

  const proof = message([
    fieldBytes(1, publicKey),
    fieldBytes(2, signature)
  ]);
  const header = message([
    fieldBytes(2, proof),
    fieldBytes(10000, signedHeaderData)
  ]);

  const fixedHeader = Buffer.alloc(12);
  CRX3_MAGIC.copy(fixedHeader, 0);
  fixedHeader.writeUInt32LE(CRX3_VERSION, 4);
  fixedHeader.writeUInt32LE(header.length, 8);

  await ensureDir(path.dirname(crxPath));
  await fs.writeFile(crxPath, Buffer.concat([fixedHeader, header, zip]));
}

export async function readCrxInfo(crxPath) {
  const crx = await fs.readFile(crxPath);
  if (crx.subarray(0, 4).toString("utf8") !== "Cr24") {
    throw new Error(`${crxPath} is not a CRX file.`);
  }
  return {
    version: crx.readUInt32LE(4),
    headerSize: crx.readUInt32LE(8),
    totalSize: crx.length
  };
}

function extensionIdBytes(publicKey) {
  return crypto.createHash("sha256").update(publicKey).digest().subarray(0, 16);
}

function message(parts) {
  return Buffer.concat(parts);
}

function fieldBytes(fieldNumber, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  return Buffer.concat([
    varint((fieldNumber << 3) | 2),
    varint(bytes.length),
    bytes
  ]);
}

function varint(value) {
  const bytes = [];
  let current = value;
  while (current > 0x7f) {
    bytes.push((current & 0x7f) | 0x80);
    current = Math.floor(current / 128);
  }
  bytes.push(current);
  return Buffer.from(bytes);
}

function uint32le(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value, 0);
  return buffer;
}
