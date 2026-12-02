# Scripts de Grendow

`aiostreams-debug.py` consulta dos instancias de AIOStreams para el mismo ID de IMDb y compara los resultados por hash o nombre de archivo. El informe JSON incluye resolución, etiquetas de vídeo y pistas de audio y subtítulos cuando la respuesta las proporciona. Requiere Python 3 y usa su biblioteca estándar.

Guarda la configuración en `scripts/custom/.env`. Si el archivo aún no existe, créalo desde `.env.example` con `(umask 077; cp scripts/custom/.env.example scripts/custom/.env)`. Completa cada base con el ID de configuración y pega en su variable `_TOKEN` el segmento entre el ID y `manifest.json`. Git ignora `.env` y los informes guardados en la ruta por defecto. Docker excluye el directorio de scripts locales de la imagen.

Desde la raíz del repo, ejecuta el comando con el ID de la película o con el ID, la temporada y el episodio de la serie.

```sh
python3 scripts/custom/aiostreams-debug.py compare tt1951264
python3 scripts/custom/aiostreams-debug.py compare tt0903747 --season 1 --episode 1
```

El informe se guarda en `scripts/custom/reports/`. Usa `--overwrite` para repetir una comparación y sustituir el informe anterior.

Para investigar resultados ausentes, entra en **Miscellaneous → Display** en modo avanzado, activa **Statistic Streams** y selecciona `addon` y `filter`. El informe guarda los resúmenes bajo `instances.<instancia>.statistics`. Usa esos resúmenes para comparar cuántos resultados devolvió cada addon y cuántos descartaron los filtros.
