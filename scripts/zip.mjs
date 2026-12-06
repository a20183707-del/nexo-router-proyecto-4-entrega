import {crc32,deflateRawSync} from 'node:zlib';

// A deterministic ZIP32 archive with UTF-8 names and ordinary deflate entries.
export function zipFiles(files, storedEntries = new Map()) {
 const chunks=[], directory=[];
 let offset=0;
 for (const [path, value] of files) {
  const name=Buffer.from(path,'utf8'), raw=Buffer.from(value);
  const method=path.endsWith('.zip') ? 0 : 8;
  const packed=method === 0 ? raw : deflateRawSync(raw,{level:9});
  if (method === 0) storedEntries.set(path, {offset:offset + 30 + name.length, length:raw.length});
  const checksum=crc32(raw), date=33, flags=0x800;
  const local=Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50,0); local.writeUInt16LE(20,4);
  local.writeUInt16LE(flags,6); local.writeUInt16LE(method,8); local.writeUInt16LE(date,12);
  local.writeUInt32LE(checksum,14); local.writeUInt32LE(packed.length,18); local.writeUInt32LE(raw.length,22); local.writeUInt16LE(name.length,26);
  const central=Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);
  central.writeUInt16LE(flags,8);central.writeUInt16LE(method,10);central.writeUInt16LE(date,14);
  central.writeUInt32LE(checksum,16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
  chunks.push(local,name,packed);directory.push(central,name);offset+=local.length+name.length+packed.length;
 }
 const toc=Buffer.concat(directory),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(toc.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...chunks,toc,end]);
}

// Return slices into a trusted, generated ZIP32 archive without inflating or duplicating its embedded releases.
export function storedZipMembers(buffer) {
 const end = buffer.length - 22;
 if (end < 0 || buffer.readUInt32LE(end) !== 0x06054b50) throw Error('Directorio ZIP ausente.');
 const entries = new Map();
 const count = buffer.readUInt16LE(end + 10);
 let at = buffer.readUInt32LE(end + 16);
 for (let n = 0; n < count; n++) {
   if (buffer.readUInt32LE(at) !== 0x02014b50) throw Error('Directorio ZIP inválido.');
   const nameSize = buffer.readUInt16LE(at + 28);
   const name = buffer.toString('utf8', at + 46, at + 46 + nameSize);
   if (name.startsWith('archives/') && name.endsWith('.zip')) {
     if (buffer.readUInt16LE(at + 10) !== 0) throw Error('Se esperaba una versión histórica sin comprimir: ' + name);
     const local = buffer.readUInt32LE(at + 42);
     if (buffer.readUInt32LE(local) !== 0x04034b50) throw Error('Entrada ZIP inválida.');
     const offset = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
     const length = buffer.readUInt32LE(at + 24);
     if (offset + length > buffer.length || crc32(buffer.subarray(offset, offset + length)) !== buffer.readUInt32LE(at + 16)) {
       throw Error('Archivo histórico dañado: ' + name);
     }
     entries.set(name, {offset,length});
   }
   at += 46 + nameSize + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
 }
 if (at !== end) throw Error('Tamaño del directorio ZIP inválido.');
 return entries;
}
