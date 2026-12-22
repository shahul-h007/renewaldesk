// A sign that updates as the owner types. All decoration stays out of the accessibility tree.
export function Shopfront({ name }: { name: string }) {
  const sign = name.trim() || 'Your business';
  return (
    <svg viewBox="0 0 450 252" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="shopGlass" x2=".8" y2="1">
          <stop stopColor="#B7E2FF" />
          <stop offset="1" stopColor="#80B6FD" />
        </linearGradient>
        <linearGradient id="shopBlue" x2="1" y2=".5">
          <stop stopColor="#2967FA" />
          <stop offset="1" stopColor="#1644D5" />
        </linearGradient>
      </defs>
      <circle cx="338" cy="66" r="35" fill="#ffda82" />
      <path
        fill="#fff"
        d="M37 62a13 13 0 0 1 14-12 24 24 0 0 1 46 0 14 14 0 0 1 17 12zm308 19a13 13 0 0 1 12-9 17 17 0 0 1 33 0 12 12 0 0 1 13 9z"
      />
      <path
        fill="#D0E1FF"
        d="M4 221v-78h34v-32h51v27h37v76h165v-82l38-21 37 21v18h27v-37h34v65h19v43Z"
      />
      <path
        d="M51 121v71m13-71v71m13-71v71m328-69v91m11-91v91"
        stroke="#E7F0FF"
        strokeWidth="5"
        strokeDasharray="10 6"
      />
      <path stroke="#7697CF" strokeWidth="2" strokeLinecap="round" d="M7 222h436" />
      <ellipse cx="218" cy="229" rx="181" ry="9" fill="#C7DBFF" />
      <path fill="#fff" d="M96 71h247v149H96z" />
      <path fill="#ccdfff" d="M315 72h28v148h-28z" />
      <path fill="#17397F" d="M92 211h256v11H92z" />
      <rect x="87" y="38" width="264" height="52" rx="9" fill="url(#shopBlue)" />
      <text
        x="219"
        y="69"
        textAnchor="middle"
        fill="#fff"
        fontSize={Math.min(18, 245 / Math.min(24, sign.length))}
        fontFamily="DeskSans, sans-serif"
        fontWeight="700"
      >
        {sign.length > 24 ? sign.slice(0, 23) + '…' : sign}
      </text>
      <g stroke="#2553A4" strokeWidth="4" fill="url(#shopGlass)">
        <path d="M113 118h124v78H113zM257 117h60v95h-60z" />
        <path d="M175 120v76" />
      </g>
      <path
        stroke="white"
        strokeWidth="7"
        opacity=".45"
        d="m128 174 32-42m-21 52 32-42m21 21 20-26m61 30 28-37"
      />
      <path stroke="#24438a" strokeWidth="4" strokeLinecap="round" d="M268 173v13" />
      <path d="M96 119h247v16H96z" fill="#124899" opacity=".15" />
      <path d="M92 85h254l16 26H76z" fill="#fff" />
      {Array.from({ length: 11 }, (_, i) => (
        <g key={i}>
          <path
            d={`M${92 + (i * 254) / 11} 85h23.1L${102 + i * 26} 111h-26Z`}
            fill={i % 2 ? '#fff' : '#3975FF'}
          />
          <path d={`M${76 + i * 26} 111h26v3a13 12 0 0 1-26 0Z`} fill={i % 2 ? '#E4EDFF' : '#1C52DD'} />
        </g>
      ))}
      <path d="M255 213h66v9h-66zm-9 9h84v6h-84z" fill="#789BD9" />
      <path d="M243 227h91" stroke="#415F9C" strokeWidth="2" />
      <g transform="translate(64 199)">
        <path
          d="M0 3Q-47-4-34-29Q-17-32-6-9Q-24-56-4-61Q12-63 1-16Q12-46 27-39Q40-24 0 3"
          fill="#138673"
        />
        <path d="M0 1q-30-26-14-39Q-2-33 0-13Q12-34 22-23Q23-10 0 1" fill="#46C5A5" />
        <path d="M-16-5h32l-5 27h-22z" fill="#E78845" />
        <rect x="-19" y="-7" width="38" height="7" rx="2" fill="#FFB561" />
      </g>
      <g stroke="#193568" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
        {[346, 403].map((x) => (
          <g key={x}>
            <circle cx={x} cy="217" r="13" fill="#203766" />
            <circle cx={x} cy="217" r="7" fill="#DEE8FF" />
          </g>
        ))}
        <path d="m403 217-16-45h-10m-41 34h23l15 10h-28" />
        <path
          d="M326 209q0-21 23-21 18 0 20 17h7q12-7 7-26h10l8 23q-11 0-15 14h-28l-7-7Z"
          fill="#FFBD48"
        />
        <path d="M329 185h32" strokeWidth="7" />
        <path d="M383 173q0-6 14-6v12q-14 0-14-6Z" fill="#FFDF89" />
        <rect x="318" y="161" width="31" height="21" rx="3" fill="#fff" />
        <path d="M330 162h6v8h-6z" stroke="none" fill="#2D67F4" />
      </g>
    </svg>
  );
}
