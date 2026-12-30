import { join } from 'node:path'
import { EngineInstaller } from '../src/main/engines/install.ts'
import { EngineStore } from '../src/main/engines/store.ts'
import type { EngineId } from '../src/shared/types.ts'

const [root, id] = process.argv.slice(2)
if (!root || (id !== 'rpcs3' && id !== 'shadps4')) throw new Error('usage: smoke-install <dir> <rpcs3|shadps4>')
const engine: EngineId = id
const store = new EngineStore(join(root, 'engines'))
await new EngineInstaller(store, () => undefined).install(engine)
console.log(store.status(engine))
