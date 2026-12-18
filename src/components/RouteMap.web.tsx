import { Map as MapLibreMap, LngLatBounds, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { StyleSheet, View } from "react-native";
import type { RouteMapProps } from "./RouteMap";

// The same bright 3D map as inside the tour (TourMap.web.tsx), tilted the same way, so the
// tour page shows what the walk will look like. Importing it also sets up the map engine.
import { buildStyle } from "./TourMap.web";

/** The route: orange (the app's colour) on a white edge, so it stands out on the green map. */
const ROUTE_COLOR = "#D85A30";
const PITCH = 50;

/** The start is an orange dot; every stop is a white dot with an orange edge. */
function makePinElement(isStart: boolean): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = isStart ? "16px" : "14px";
  el.style.height = isStart ? "16px" : "14px";
  el.style.borderRadius = "50%";
  el.style.background = isStart ? ROUTE_COLOR : "#FFFFFF";
  el.style.border = isStart ? "3px solid #FFFFFF" : `3px solid ${ROUTE_COLOR}`;
  el.style.boxShadow = "0 2px 5px rgba(0,0,0,0.35)";
  return el;
}

/** The tour page's map on the web: the tour's own 3D map, with the route and its stops. */
export default function RouteMap({ region, pins, polyline, dashedPolyline, style }: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: buildStyle(),
      pitch: PITCH,
      maxPitch: 65,
      center: [region.lng, region.lat],
      zoom: 15,
      attributionControl: false,
    });
    mapRef.current = map;

    // Frames the whole route. The page can still be laying out when the map
    // loads (a canvas too small to fit the route), so it's framed again each
    // time the map's box changes size, until someone moves the map themselves.
    let moved = false;
    let framed: LngLatBounds | null = null;
    const frame = () => {
      const el = containerRef.current;
      if (!framed || moved || !el || el.clientWidth < 140 || el.clientHeight < 140) return;
      map.fitBounds(framed, { padding: 48, maxZoom: 17, pitch: PITCH, duration: 0 });
    };
    map.on("dragstart", () => (moved = true));
    map.on("zoomstart", (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) moved = true;
    });
    const resizeObserver = new ResizeObserver(() => {
      map.resize();
      frame();
    });
    resizeObserver.observe(containerRef.current);
    map.once("remove", () => resizeObserver.disconnect());

    map.on("load", () => {
      pins.forEach((pin) => {
        new Marker({ element: makePinElement(pin.id === "start") })
          .setLngLat([pin.lng, pin.lat])
          .addTo(map);
      });

      if (polyline && polyline.length > 1) {
        map.addSource("route", {
          type: "geojson",
          data: {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: polyline.map((p) => [p.lng, p.lat]),
            },
          },
        });
        map.addLayer({
          id: "route-edge",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#FFFFFF", "line-width": dashedPolyline ? 6 : 8 },
        });
        map.addLayer({
          id: "route-line",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ROUTE_COLOR,
            "line-width": dashedPolyline ? 3 : 5,
            ...(dashedPolyline ? { "line-dasharray": [2, 2] } : {}),
          },
        });
      }

      const points = polyline && polyline.length > 1 ? polyline : pins.map((p) => ({ lat: p.lat, lng: p.lng }));
      if (points.length > 1) {
        const bounds = points.reduce(
          (b, p) => b.extend([p.lng, p.lat]),
          new LngLatBounds([points[0].lng, points[0].lat], [points[0].lng, points[0].lat])
        );
        framed = bounds;
        frame();
      }
    });

    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Map is built once from the initial region/pins/polyline; the screens that
    // use this all mount fresh per tour rather than mutating props in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={[styles.container, style as StyleProp<ViewStyle>]}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "hidden", position: "relative" },
});
