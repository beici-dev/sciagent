// KML is XML, but a scientific workflow wants coordinates out of it, not a DOM. This walks the
// text for placemarks and geometries, which is enough for field data and avoids a parser dependency.
export function parseKml(text) {
  const placemarks = [];
  const blockRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g;
  for (const m of text.matchAll(blockRe)) {
    const body = m[1];
    const name = (body.match(/<name>([\s\S]*?)<\/name>/) || [, ''])[1].trim();
    const description = (body.match(/<description>([\s\S]*?)<\/description>/) || [, ''])[1].trim();

    const geometries = [];
    for (const g of body.matchAll(/<(Point|LineString|LinearRing|Polygon)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
      const kind = g[1];
      const coordsBlock = (g[2].match(/<coordinates>([\s\S]*?)<\/coordinates>/) || [, ''])[1];
      const coords = coordsBlock
        .trim().split(/\s+/).filter(Boolean)
        .map((triple) => {
          const [lon, lat, alt] = triple.split(',').map(Number);
          return { lon, lat, alt: Number.isFinite(alt) ? alt : null };
        })
        .filter((c) => Number.isFinite(c.lon) && Number.isFinite(c.lat));
      if (coords.length) geometries.push({ kind, coords });
    }
    placemarks.push({ name, description, geometries });
  }
  return { placemarks };
}

export function boundsOf(parsed) {
  const pts = parsed.placemarks.flatMap((p) => p.geometries.flatMap((g) => g.coords));
  if (!pts.length) return null;
  const lats = pts.map((p) => p.lat);
  const lons = pts.map((p) => p.lon);
  return {
    north: Math.max(...lats), south: Math.min(...lats),
    east: Math.max(...lons), west: Math.min(...lons),
    points: pts.length,
  };
}