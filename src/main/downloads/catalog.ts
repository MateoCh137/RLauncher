import type { CatalogGame } from '../../shared/types.ts'

export interface CatalogEntry extends CatalogGame {
  url: string
  fileName: string
  sha256: string
}

export const CATALOG: CatalogEntry[] = [
  {
    id: 'hexahedron',
    title: 'Hexahedron',
    author: 'Xma1',
    license: 'MIT',
    platform: 'ps3',
    description: 'Puzle en 3D: los dados caen a un pozo y ruedan una cara con cada movimiento.',
    page: 'https://github.com/markxma1/hexahedron',
    size: 870_736,
    url: 'https://github.com/markxma1/hexahedron/releases/download/v0.1/HEXAHEDRON-ps3.pkg',
    fileName: 'Hexahedron.pkg',
    sha256: 'decb316684fe9388915f51e4a956f953172e900512f0e186861f07b525cf74a4',
  },
  {
    id: 'novuss',
    title: 'Novuss',
    author: 'Kaspars Ciematnieks',
    license: 'MIT',
    platform: 'ps3',
    description: 'El billar letón de discos y taco, con reglas oficiales, rival automático y dos jugadores.',
    page: 'https://github.com/kaspars1985/novuss-ps3',
    size: 5_065_776,
    url: 'https://github.com/kaspars1985/novuss-ps3/releases/download/v1.2/NOVUSS.pkg',
    fileName: 'Novuss.pkg',
    sha256: '5ecefc89ad6eaa807cf630aa74d252ae495bd530ed0a397c166e90e0bcd63e46',
  },
  {
    id: 'tanaka-doom',
    title: 'TanakaDOOM',
    author: 'kan8223',
    license: 'GPL-2.0, con los datos shareware de DOOM',
    platform: 'ps3',
    description: 'El primer episodio de DOOM, con música, sonido y seis ranuras para guardar.',
    page: 'https://github.com/kan8223-dotcom/TanakaDOOM-cGcm',
    size: 27_421_616,
    url: 'https://github.com/kan8223-dotcom/TanakaDOOM-cGcm/releases/download/v0.3/doom_ps3_v09_tmp_save.pkg',
    fileName: 'TanakaDOOM.pkg',
    sha256: 'be4d7a5bde31018e8dd0a4a0a1ac71b359379df41a66b6c873502bdf0665178e',
  },
]
