import { readdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const dir = path.resolve('public/assets/words')
const files = (await readdir(dir)).filter((file) => file.endsWith('.jpg'))

for (const file of files) {
  const input = path.join(dir, file)
  const output = path.join(dir, file.replace(/\.jpg$/, '.webp'))
  await sharp(input).resize(512, 512, { fit: 'cover' }).webp({ quality: 82 }).toFile(output)
  await unlink(input)
}

console.log(`optimized ${files.length} images`)
