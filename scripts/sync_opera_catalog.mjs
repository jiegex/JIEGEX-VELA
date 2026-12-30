import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateOperaCatalog } from '../src/opera-catalog-contract.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const source=resolve(root,'sources/opera-catalog.json')
const mirror=resolve(root,'public/sources/opera-catalog.json')
const bytes=await readFile(source)
const catalog=JSON.parse(bytes.toString('utf8'))
const errors=validateOperaCatalog(catalog)
if(errors.length)throw new Error('Invalid opera catalog:\\n'+errors.join('\\n'))
if(process.argv.includes('--check')){
 const published=await readFile(mirror)
 if(!bytes.equals(published))throw new Error('public/sources/opera-catalog.json is not byte-identical to sources/opera-catalog.json')
 console.log('Opera catalog mirror is byte-identical.')
}else{
 await mkdir(dirname(mirror),{recursive:true})
 await writeFile(mirror,bytes)
 console.log('Generated public/sources/opera-catalog.json from the canonical catalog.')
}
