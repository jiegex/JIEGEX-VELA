import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateKtvCatalog } from '../src/ktv-contract.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const source=resolve(root,'sources/ktv.json')
const mirror=resolve(root,'public/sources/ktv.json')
const bytes=await readFile(source)
const catalog=JSON.parse(bytes.toString('utf8'))
const errors=validateKtvCatalog(catalog)
if(errors.length)throw new Error('Invalid KTV catalog:\n'+errors.join('\n'))
const normalizedBlobSha=input=>{
 const body=Buffer.from(input.toString('utf8').replace(/\r\n/g,'\n'))
 return createHash('sha1').update(Buffer.concat([Buffer.from('blob '+body.length+'\0'),body])).digest('hex')
}
if(process.argv.includes('--check')){
 const published=await readFile(mirror)
 if(!bytes.equals(published))throw new Error('KTV public mirror is not byte-identical to sources/ktv.json')
 if(normalizedBlobSha(bytes)!==normalizedBlobSha(published))throw new Error('KTV Git Blob SHA mismatch after CRLF normalization')
 console.log('KTV catalog mirror byte-identical; normalized Git Blob SHA matches: '+normalizedBlobSha(bytes))
}else{
 await mkdir(dirname(mirror),{recursive:true})
 await writeFile(mirror,bytes)
 console.log('Generated public/sources/ktv.json from canonical sources/ktv.json.')
}
