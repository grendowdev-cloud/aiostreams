# AIOStreams Grendow

La rama **stable** contiene los cambios del fork sobre una release oficial. **main** sigue el upstream.
La versión del archivo package.json es la base oficial. El dashboard muestra esa base y el tag
de compilación del fork. Las imágenes incluyen la base en la etiqueta OCI io.grendow.upstream.version.

## Consultar o incorporar upstream

    bash scripts/grendow-upstream.sh check
    git switch stable
    git pull --ff-only
    bash scripts/grendow-upstream.sh update

El comando update incorpora la última release estable de Viren070/AIOStreams.
Si Git encuentra un conflicto, resuélvelo antes de validar y subir la rama.

## Publicar una imagen

Desde stable, publica primero la rama y después un tag X.Y.Z-grendow.N.
Usa la versión de package.json para X.Y.Z. Empieza en .1 con cada nueva versión upstream.

    git push origin stable
    git tag -a 2.38.1-grendow.1 -m 'AIOStreams Grendow 2.38.1-grendow.1'
    git push origin 2.38.1-grendow.1
    gh run list --workflow grendow-image.yml

El workflow valida la base y ejecuta las pruebas. Luego publica linux/amd64 y linux/arm64
en ghcr.io/grendowdev-cloud/aiostreams. El tag Grendow de mayor versión se promociona
a latest tras publicar su imagen. En Coolify, usa el tag versionado para poder volver al anterior.

## Audio y subtítulos en español

Spanish corresponde a España, Latino a Latinoamérica y Spanish (Unknown) al
español cuya región no se puede identificar. Required Languages permite elegir
las tres etiquetas y compara cada una por separado. Las configuraciones con
Castilian se leen como Spanish.

## Resultados en Nuvio

La descripción del primer resultado reproducible anuncia una release oficial posterior a la
base instalada cuando el servidor ya la ha comprobado. Puedes desactivar el aviso con
GRENDOW_UPSTREAM_NOTICE=false.
