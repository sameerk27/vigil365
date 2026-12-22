import React from "react";
import { COUNTRY_CENTRES } from "../services/countryCentres";
import { countryFlag } from "../services/utils";

type Country = { country: string; count: number; failures: number };

/** Every sign-in failing is worth a look first; some failing is ordinary mistyped passwords. */
export const locTone = (c: Country): "good" | "warning" | "error" =>
  c.failures === 0 ? "good" : c.failures >= c.count ? "error" : "warning";

/** Graph sends "GB"; show "United Kingdom". */
export function countryName(country?: string): string {
  if (!country) return "";
  if (country.trim().length !== 2) return country;
  try { return new Intl.DisplayNames(["en-GB"], { type: "region" }).of(country.trim().toUpperCase()) ?? country; } catch { return country; }
}

/** World map with one dot per country, sized by sign-ins and coloured by failures.
 *  The projection must stay the one public/world-land.svg was drawn with: 2 units a degree, 84°N to 56°S. */
export function SignInMap({ byCountry }: { byCountry: Country[] }) {
  const max = Math.max(...byCountry.map(c => c.count), 1);
  const dots = byCountry.flatMap(c => {
    const centre = COUNTRY_CENTRES[countryFlag(c.country)];
    return centre ? [{ ...c, x: (centre[0] + 180) * 2, y: (84 - centre[1]) * 2, r: 4 + 7 * Math.sqrt(c.count / max) }] : [];
  });
  const unplaced = byCountry.length - dots.length;
  return (
    <>
      <svg className="signin-map" viewBox="0 0 720 280" role="img"
        aria-label={`Sign-ins by country: ${byCountry.map(c => `${countryName(c.country)} ${c.count}`).join(", ")}`}>
        <image href="/world-land.svg" width="720" height="280"/>
        {dots.map(d => (
          <g key={d.country} className={`map-${locTone(d)}`}>
            <title>{`${countryName(d.country)}: ${d.count} sign-in${d.count === 1 ? "" : "s"}, ${d.failures} failed`}</title>
            <circle className="map-halo" cx={d.x} cy={d.y} r={d.r + 4}/>
            <circle cx={d.x} cy={d.y} r={Math.max(3.5, d.r * 0.6)}/>
          </g>
        ))}
      </svg>
      <p className="map-note">
        {byCountry.length} {byCountry.length === 1 ? "country" : "countries"}. Each dot sits at the centre of the country and grows with sign-ins. Red means every sign-in failed.
        {unplaced > 0 && ` ${unplaced} could not be placed on the map.`}
      </p>
    </>
  );
}
