# Contenedor de producción y escaneo

## Resultado

El candidato V3 se ensambló dos veces para linux/amd64 y ambas imágenes produjeron el mismo digest. Trivy registró cero hallazgos en las categorías examinadas. Como control se construyeron dos imágenes con la misma aplicación V2. El primer escaneo encontró 34 coincidencias. Diez tenían gravedad alta y pertenecían a las dependencias que la imagen de Node distribuía con npm. La etapa de producción se actualizó y el mismo escáner pasó a registrar cero coincidencias. Las tres imágenes arrancaron con el usuario `node` (UID 1000). La portada, el estado y una solicitud de demostración devolvieron HTTP 200. [Registro de medición](evidencia/contenedor-oci-v3.json)

| Medición | Fuente | Paquetes Alpine / Node | Críticos | Altos | Medios | Bajos |
|---|---|---:|---:|---:|---:|---:|
| Control V2 original | Revisión `c84ba357` | 19 / 199 | 0 | 10 | 19 | 5 |
| Control V2 corregido | Mismas fuentes y receta nueva | 19 / 1 | 0 | 0 | 0 | 0 |
| Candidato V3 | Revisión `863be463`, paquete Nexo 3.0.0 | 19 / 1 | 0 | 0 | 0 | 0 |

**Revisión V3 de entrada** `863be4639206ea16d275df315cae43c0e9afb2a3`. **Digest del manifiesto V3** `sha256:eecee1f715d3fb65eebeeb70bfb609c02ab8eecb1bc1b92152cac214fa655e18`. Las dos construcciones partieron de árboles recién extraídos y verificaron los hashes de las capas y archivos. En la base Alpine se ejecutaron 149 pruebas del candidato, con 145 aprobadas, cuatro omitidas por la disponibilidad de Bash y cero fallos. El entorno de desarrollo con Bash aprobó las 149 pruebas del candidato.

Las 34 coincidencias del control correspondieron a 28 avisos distintos. La actualización retiró del sistema de archivos efectivo npm, npx, Corepack y Yarn. El servidor ejecuta Node directamente y el proyecto carece de dependencias npm de producción. Las bibliotecas Alpine `libcrypto3` y `libssl3` pasaron de 3.5.9-r0 a 3.5.9-r1. `zlib` pasó de 1.3.2-r1 a 1.4-r0.

## Cómo se obtuvo el resultado

1. Se fijó el índice oficial Docker de `node:22-alpine` en `sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a`. Su manifiesto linux/amd64 es `sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c`. Se verificó el SHA-256 del manifiesto, configuración y cuatro capas. La base contenía Alpine 3.24.4 y Node 22.23.5.
2. Dentro del sistema de archivos de esa base se ejecutaron el build de Nexo y las pruebas con Bubblewrap. Para los controles V2 hubo 118 pruebas correctas, cuatro omitidas y cero fallos. Las cuatro pruebas omitidas dependen de Bash para el laboratorio GCP. Se verificaron los APK con las claves oficiales que trae Alpine y se normalizaron los metadatos de la capa.
3. Se produjo un OCI Image Layout con las cuatro capas originales y una capa adicional con el runtime, las actualizaciones y las eliminaciones indicadas por la receta. La comprobación funcional volvió a leer las capas, arrancó el entrypoint en un espacio de usuario aislado y envió solicitudes HTTP locales. El intento de usar BuildKit rootless terminó por restricciones de sockets Unix del entorno. El ensamblador implementa la etapa final conocida. La ejecución completa del Dockerfile por un constructor estándar sigue a cargo del workflow CI.
4. Trivy 0.76.2 leyó el OCI Image Layout directamente, con escaneo de vulnerabilidades de sistema y bibliotecas. La base oficial de avisos llevaba fecha 25 de noviembre de 2026 a las 01:10 UTC. El escaneo se ejecutó sin red y se comprobó el digest de configuración contra el devuelto por Trivy. Un cero se refiere a las coincidencias en las categorías y la base de avisos del ensayo. El proceso no evalúa por completo el binario Node, las rutas de código de Nexo ni la configuración de un servicio cloud.

## Reproducción

En Linux x86-64 se requieren Python 3.11 o superior, Git, GNU tar, Bubblewrap con espacios de usuario, curl, jq y aproximadamente 3 GiB de almacenamiento temporal. El ensayo de arranque usa UID 1000, igual al usuario `node` de la imagen. Se puede usar una copia limpia del ZIP con `--source-tree /ruta/proyecto` o una revisión exacta de Git. El ejemplo usa el checkout del candidato auditado y un directorio de salida nuevo.

```bash
labdir=$(mktemp -d)
python3 scripts/imagen-oci.py --revision 863be4639206ea16d275df315cae43c0e9afb2a3 --cache "$labdir/cache" --output "$labdir/candidato"
bash scripts/escanear-oci.sh "$labdir/candidato/layout" "$labdir/cache" "$labdir/candidato.json"
```

El JSON del ensamblador contiene hashes del contenido incorporado y de los archivos de entrada, la prueba HTTP y los resultados de pruebas unitarias. El script de auditoría descarga el escáner y la base histórica con sumas fijadas para permitir la comparación. Un escaneo de distribución posterior debe consultar la base vigente, como hace el workflow CI. El directorio de salida contiene la imagen completa, que puede exportarse con `tar -C "$labdir/candidato/layout" -cf "$labdir/nexo.oci.tar" .`.

Cada build del sitio incluye la documentación y el ZIP fuente. El candidato ya contenía el motor, las rutas, el frontend y los scripts V3. El informe de esta medición y su JSON definitivo se incorporaron después. Incluirlos en la distribución cambia el ZIP embebido y por tanto el digest de una imagen posterior. Para evaluar el código de una entrega posterior desde un ZIP limpio, se usa `--source-tree` y se conserva el nuevo digest generado. Los identificadores consignados corresponden sólo a los árboles de entrada registrados. [Ensamblador](../scripts/imagen-oci.py) · [Escáner reproducible](../scripts/escanear-oci.sh) · [Dockerfile](../Dockerfile) · [Trivy](https://github.com/aquasecurity/trivy/releases/tag/v0.76.2) · [Distribución de su base de avisos](https://github.com/aquasecurity/trivy-db) · [Base oficial de Node](https://hub.docker.com/_/node)

El informe completo del escáner conserva la versión de la herramienta, los paquetes inventariados y las capas analizadas. [Descargar salida original de Trivy](evidencia/trivy-candidato-v3.json)

## Descargar la imagen medida

La imagen OCI para Linux AMD64 está empaquetada en un TAR de 71.260.160 bytes. El manifiesto de ese archivo tiene el mismo digest que las dos construcciones documentadas. Para revisar sus metadatos desde un equipo con Skopeo, guarde el archivo y ejecute el comando siguiente.

```sh
skopeo inspect oci-archive:Nexo_Router_V3_OCI_linux_amd64.tar
```

[Descargar la imagen OCI del candidato V3](https://chatgpt.com/library?file_id=libfile_fde3_f-2ea2f94794fc819198f11718f7163b0e_0bf86ffdea508191a710b9fc359e17a0&account_id=personal)
