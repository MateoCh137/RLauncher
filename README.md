# RLauncher

Launcher de juegos de PS3 y PS4 para Windows y Linux. Le das una carpeta, averigua de qué consola es cada juego
mirando dentro de los archivos y prepara el motor adecuado para abrirlo.

| Consola | Motor | Cómo funciona |
| --- | --- | --- |
| PS3 | [RPCS3](https://rpcs3.net) | Emulación: recompila el código del procesador Cell |
| PS4 | [shadPS4](https://shadps4.net) | Traducción: el código x86-64 corre en tu CPU y se traducen sistema y gráficos |

RLauncher no incluye juegos, firmware ni claves. Tienes que extraerlos de tus propias consolas y discos.

## Desarrollo

Necesitas Node 22.18 o posterior y pnpm.

```sh
pnpm install
pnpm dev            # abre la app con recarga en caliente
pnpm check          # tipos y tests
pnpm demo:games     # crea juegos ficticios en demo-games/ para probar la interfaz
pnpm dist:linux     # AppImage en dist/
pnpm dist:win       # instalador; ejecútalo en Windows
```

## Qué reconoce

- **PS3:** copias de disco (`PS3_GAME`), juegos instalados, ISO y PKG. Un ISO cifrado necesita su `.dkey` al lado, con el mismo nombre.
- **PS4:** carpetas de juego (`eboot.bin` y `sce_sys`) y ZAR. Los PKG se reconocen, pero shadPS4 no puede abrirlos.
- **ZIP:** con cualquiera de los anteriores dentro. Se descomprime desde la ficha del juego. RAR y 7z no se abren.
- **Ejecutables sueltos:** SELF y ELF de ambas consolas, arrastrándolos a la ventana.

## Descargas

La sección **Descargar** admite dos orígenes:

- **Juegos libres:** un catálogo corto de juegos que sus autores publican gratis. Está en `src/main/downloads/catalog.ts`,
  con versión y SHA-256 fijos. Añade solo juegos cuya licencia permita distribuirlos.
- **Un enlace tuyo:** enlace directo (http o https) a un ISO, PKG, ZAR o ZIP, por ejemplo de tu NAS.

Las descargas se pausan, se reanudan (también tras cerrar la app) y al terminar pasan a la estantería.

## Requisitos para jugar

- Procesador x86 de 64 bits (con AVX2 para PS4) y gráfica con Vulkan.
- PS3: el firmware `PS3UPDAT.PUP`, que Sony publica en su web.
- PS4: algunos juegos piden módulos `.sprx` extraídos de tu consola.

## Cómo está organizado

- `src/main/detect`: identificación por cabeceras (SFO, ISO 9660, PKG, SELF, ELF).
- `src/main/system`: lectura del hardware y elección del perfil gráfico.
- `src/main/engines`: descarga verificada con SHA-256, configuración por juego y lanzamiento.
- `src/main/downloads`: catálogo, gestor de descargas y reanudación.
- `src/main/auth.ts`, `library.ts`: cuentas locales (scrypt) y biblioteca en SQLite.
- `src/renderer`: interfaz en React.

Los datos se guardan en `~/.config/RLauncher` o `%APPDATA%\RLauncher`. **Las partidas están ahí**, dentro de `engines/`.
