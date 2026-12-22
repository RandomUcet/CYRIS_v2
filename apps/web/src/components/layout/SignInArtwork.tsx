export function SignInArtwork() {
  return (
    <svg className="login-art" aria-hidden="true" focusable="false" viewBox="0 0 800 800" fill="none">
      <defs>
        {/* Project the C from cyris.svg on a 15 : -6 : 16 grid. */}
        <path id="cyris-plate" d="M105 -42 480 -192V-96L165 30 90 140V204L165 254 480 128V224L105 374 0 304V112Z"/>
        <g id="cyris-stack">
          <use href="#cyris-plate"/>
          <use href="#cyris-plate" x="8" y="3.2"/>
          <use href="#cyris-plate" x="16" y="6.4"/>
          <use href="#cyris-plate" x="24" y="9.6"/>
        </g>
        <linearGradient id="cyris-face" x1="0" y1="0" x2="0.8" y2="1">
          <stop stopColor="#ff843c"/>
          <stop offset=".54" stopColor="#e15c19"/>
          <stop offset="1" stopColor="#bd3907"/>
        </linearGradient>
        <linearGradient id="cyris-edge" x1="0" y1="0" x2=".28" y2="1">
          <stop stopColor="#e0e0da"/>
          <stop offset=".48" stopColor="#989893"/>
          <stop offset="1" stopColor="#525250"/>
        </linearGradient>
        <path id="cyris-register" d="M-7 0H7M0-7V7"/>
        <pattern id="cyris-screen" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 4 4 0" stroke="#351600" strokeOpacity=".22"/>
        </pattern>
      </defs>
      <g transform="translate(240 340)">
        <g stroke="#aaa9a1" opacity=".38" strokeWidth=".8">
          <path d="M-300 120 620-248M-300 536 620 168M0-380V500M480-380V500M-160-380V500M320-380V500"/>
          <path d="M-300-8 620-376M-300 408 620 40M-260-2 610 346M-260 200 590 540" strokeDasharray="5 6"/>
        </g>
        <g className="login-wires" stroke="#e15c19" strokeWidth="1.25">
          <use href="#cyris-plate" x="-160" y="-64" opacity=".4"/>
          <use href="#cyris-plate" x="-144" y="-57.6" opacity=".65"/>
          <use href="#cyris-plate" x="-128" y="-51.2"/>
        </g>
        <g stroke="url(#cyris-edge)" fill="#181918" strokeWidth="1.35">
          <use className="login-rear" href="#cyris-stack" x="-112" y="-44.8"/>
          <use className="login-middle" href="#cyris-stack" x="-80" y="-32"/>
          <use className="login-front" href="#cyris-stack" x="-48" y="-19.2"/>
        </g>
        <g className="login-face">
          <g className="login-ink">
            <use href="#cyris-plate" fill="url(#cyris-face)" stroke="#ff9a58" strokeWidth="1.2"/>
            <use href="#cyris-plate" fill="url(#cyris-screen)"/>
          </g>
          <use className="login-trace" href="#cyris-plate" stroke="#ffb479" strokeWidth="2" opacity="0"/>
        </g>
        <g stroke="#dddcd5" strokeWidth="1.4">
          <use href="#cyris-register" x="-160" y="64"/>
          <use href="#cyris-register" x="0" y="416"/>
          <use href="#cyris-register" x="480" y="0"/>
          <use href="#cyris-register" x="320" y="-256"/>
        </g>
      </g>
    </svg>
  );
}

/** Static, subtle layered C motif rendered in the free bottom space of the expanded graphite sidebar. */
export function SidebarArtwork({ className }: { className?: string }) {
  return (
    <svg className={className} aria-hidden="true" focusable="false" viewBox="0 0 800 800" fill="none">
      <defs>
        <path id="cyris-nav-plate" d="M105 -42 480 -192V-96L165 30 90 140V204L165 254 480 128V224L105 374 0 304V112Z"/>
        <g id="cyris-nav-stack">
          <use href="#cyris-nav-plate"/>
          <use href="#cyris-nav-plate" x="8" y="3.2"/>
          <use href="#cyris-nav-plate" x="16" y="6.4"/>
          <use href="#cyris-nav-plate" x="24" y="9.6"/>
        </g>
        <linearGradient id="cyris-nav-face" x1="0" y1="0" x2="0.8" y2="1">
          <stop stopColor="#ff843c"/>
          <stop offset=".54" stopColor="#e15c19"/>
          <stop offset="1" stopColor="#bd3907"/>
        </linearGradient>
        <linearGradient id="cyris-nav-edge" x1="0" y1="0" x2=".28" y2="1">
          <stop stopColor="#e0e0da"/>
          <stop offset=".48" stopColor="#989893"/>
          <stop offset="1" stopColor="#525250"/>
        </linearGradient>
        <path id="cyris-nav-register" d="M-7 0H7M0-7V7"/>
      </defs>
      <g transform="translate(240 340)">
        <g stroke="#aaa9a1" opacity=".32" strokeWidth=".8">
          <path d="M-300 120 620-248M-300 536 620 168M0-380V500M480-380V500M-160-380V500M320-380V500"/>
          <path d="M-300-8 620-376M-300 408 620 40M-260-2 610 346M-260 200 590 540" strokeDasharray="5 6"/>
        </g>
        <g stroke="#e15c19" strokeWidth="1.25">
          <use href="#cyris-nav-plate" x="-160" y="-64" opacity=".4"/>
          <use href="#cyris-nav-plate" x="-144" y="-57.6" opacity=".65"/>
          <use href="#cyris-nav-plate" x="-128" y="-51.2"/>
        </g>
        <g stroke="url(#cyris-nav-edge)" fill="#181918" strokeWidth="1.35">
          <use href="#cyris-nav-stack" x="-112" y="-44.8"/>
          <use href="#cyris-nav-stack" x="-80" y="-32"/>
          <use href="#cyris-nav-stack" x="-48" y="-19.2"/>
        </g>
        <use href="#cyris-nav-plate" fill="url(#cyris-nav-face)" stroke="#ff9a58" strokeWidth="1.2"/>
        <g stroke="#dddcd5" strokeWidth="1.4">
          <use href="#cyris-nav-register" x="-160" y="64"/>
          <use href="#cyris-nav-register" x="0" y="416"/>
          <use href="#cyris-nav-register" x="480" y="0"/>
          <use href="#cyris-nav-register" x="320" y="-256"/>
        </g>
      </g>
    </svg>
  );
}
