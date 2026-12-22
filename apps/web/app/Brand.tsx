import { useId } from "react";

// A small vector mark and a construction elevation keep sign-in light on mobile data.
export function Brand() {
  return (
    <div className="brand" role="img" aria-label="JengaPro by Evodi Technologies">
      <svg width="35" height="40" viewBox="0 0 32 38" aria-hidden="true">
        <path d="M0 9 16 0l16 9-8 4.5-8-4.5-8 4.5Z" fill="#5cdfcb" />
        <path d="M0 13.5 7 17v9l9 5v7L0 29Z" fill="currentColor" />
        <path d="m32 13-8 4.5v8L16 30v8l16-9zM10 18.5v6L16 28l5-3v-7l-5 3Z" fill="#5cdfcb" />
      </svg>
      <div>
        <strong>JengaPro</strong>
        <span>by Evodi Technologies</span>
      </div>
    </div>
  );
}

export function ConstructionArt() {
  const hatchId = useId();
  const gridId = useId();
  return (
    <svg
      aria-hidden="true"
      className="construction-art"
      viewBox="0 0 720 395"
      fill="none"
      preserveAspectRatio="xMidYMax meet"
    >
      <defs>
        <pattern
          id={hatchId}
          width="12"
          height="10"
          patternUnits="userSpaceOnUse"
          patternTransform="skewY(-26)"
        >
          <path d="M0 0H12V10" stroke="#60abae" strokeWidth="1.5" />
        </pattern>
        <pattern id={gridId} width="24" height="30" patternUnits="userSpaceOnUse">
          <path d="M0 0H24V30" stroke="#3c8293" strokeWidth="1.5" />
        </pattern>
      </defs>
      <circle cx="482" cy="183" r="124" fill="#5cdfcb" fillOpacity=".07" />
      <circle cx="482" cy="183" r="149" stroke="#80e7da" strokeOpacity=".14" strokeDasharray="2 5" />
      <path
        d="M0 310h42v-61h36v-29h35v52h71v-18h42v-55h32v22h73v86h186v-72h50v-18h50v-21h41v78h35v-33h53v183H0Z"
        fill="#1e465b"
      />
      <path d="M482 54V5M329 185h-45m392 0h-42M40 318H710M40 351H710" stroke="#5cdfcb" strokeOpacity=".4" />
      <g stroke="#83e9d9" strokeWidth="1.65" strokeLinejoin="round">
        <path d="M133 310V84h17v226M59 84h394l-18-11H59zM112 73l30-43 37 43m-51 0 14-43 14 43m-97 0 83-43 189 43m19 11v74m9-74v74m-9 0h9l-4.5 9-17 13h34l-17-13" />
        <path d="M96 84H68v19h28zm34 0h28v16h-28z" fill="#1a5867" />
        <path d="M309 181h92v10h-92z" fill="#e8b762" stroke="#e8b762" />
        {Array.from({ length: 12 }, (_, i) => "M133 " + (100 + i * 17) + "l17 17m-17 0 17-17").map((d) => (
          <path key={d} d={d} strokeOpacity=".6" />
        ))}
        {Array.from({ length: 19 }, (_, i) => "M" + (58 + i * 20) + " 84l10-11 10 11").map((d) => (
          <path key={d} d={d} strokeOpacity=".65" />
        ))}
      </g>
      <path d="M401 192 528 132l91 36v220H401Z" fill="#132f43" />
      <path d="M401 192 528 132v256H401Z" fill={"url(#" + hatchId + ")"} />
      <path d="M528 132l91 36v220H528Z" fill="#225569" />
      <g stroke="#7dd1c9" strokeWidth="1.6">
        {Array.from({ length: 8 }, (_, i) => "M401 " + (192 + i * 30) + "l127-60 91 36v8l-91-36-127 60Z").map(
          (d) => (
            <path key={d} d={d} fill="#154356" />
          ),
        )}
        <path d="M401 182v200m32-214v202m32-222v222m31-234v234m32-249v260m30-247v247m30-233v236m31-228v219" />
      </g>
      <path d="M81 281h163v114H81Z" fill="#214c63" />
      <path d="M81 281h163v114H81Z" fill={"url(#" + gridId + ")"} />
      <path d="M193 253l116-48 159 65v125H193Z" fill="#1a4258" />
      <path d="M193 253l116-48v190H193Z" fill="#235e6e" />
      <g stroke="#89dfd7" strokeWidth="1.85" strokeLinejoin="round">
        {Array.from(
          { length: 6 },
          (_, i) => "M193 " + (253 + i * 32) + "l116-48 159 65v8l-159-65-116 48Z",
        ).map((d) => (
          <path key={d} d={d} fill="#2c6574" />
        ))}
        <path d="M193 243v145m39-161v161m38-178v178m39-193v193m40-178v180m40-162v162m40-146v146m39-132v132" />
      </g>
      <path
        fill="#112e42"
        d="M0 355h48v-36h80v46h120v-30h33v43h126v-15h70v-49h70v-21h30v53h88v-21h55v100H0Z"
      />
    </svg>
  );
}
