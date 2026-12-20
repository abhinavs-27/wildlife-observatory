// Static, locally drawn landscape. No camera pixels or remote assets.
function grove(start: number, end: number, count: number, height: number, base: number, rise: number) {
  return Array.from({ length: count }, (_, i) => {
    const t = i/count;
    const x = start + (end-start)*t;
    const h = height * (.55+.45*Math.sin(47*i)**2) * (.44+.56*t);
    return <use key={i} href="#fir" transform={`translate(${Math.round(x)} ${Math.round(base-rise*t+5*Math.sin(t*16))}) scale(${(h/100).toFixed(2)})`}/>;
  });
}

export default function Woodland() {
  return <svg aria-hidden className="woodland" viewBox="0 0 900 200" preserveAspectRatio="xMaxYMax meet">
    <defs>
      <linearGradient id="fade"><stop stopColor="#f8f7ef"/><stop offset=".45" stopColor="#f8f7ef" stopOpacity="0"/></linearGradient>
      <radialGradient id="sky"><stop stopColor="#ffdfa7"/><stop offset="1" stopColor="#f8f7ef"/></radialGradient>
      <path id="fir" d="M0-100l-3 14 2-1-6 9 4-1-7 10 6-2-9 13 7-2-9 11 5-1-9 9 12-3-13 14 7-1-11 10 14-4-16 18 15-4-7 6 16-4v19h4V-9l18 4-7-6 14 3-15-16 12 2-13-12 8 2-14-14 13 4-9-9 5 1-10-13 7 3-9-12 6 1-7-10 4 2-5-9 2 2Z"/>
    </defs>
    <ellipse cx="576" cy="96" rx="320" ry="112" fill="url(#sky)"/>
    <circle cx="579" cy="86" r="48" fill="#eb9858"/>
    <path fill="#f8f7ef" opacity=".72" d="M420 77q20-6 46-5 14-8 29-2l48 5zm180-16 38-6q21-11 43 1l45 4z"/>
    <path fill="#d9d8b9" d="M0 142Q130 126 180 144L327 90 383 105 443 86 538 125 665 77 701 88 785 41 900 69V201H0Z"/>
    <path fill="#b1c4a7" d="M0 170 224 126 281 142 414 109 511 134 645 113 732 89 900 114V201H0Z"/>
    <g fill="#86a38b">{grove(154,570,70,42,170,14)}{grove(596,920,65,56,163,48)}
      <path d="M70 201 245 165Q360 154 522 150L610 163 900 105V201Z"/></g>
    <path fill="#577e70" d="M125 200Q220 164 412 166T760 131L900 111V201Z"/>
    <g fill="#426959">{grove(686,927,38,100,175,44)}{grove(322,490,17,58,190,8)}</g>
    <g fill="#204c42">
      <path d="M200 201Q355 168 482 183T685 171Q784 144 900 126V202Z"/>
      {grove(763,921,12,148,166,18)}
      <use href="#fir" transform="translate(852 147) scale(1.32)"/>
      <use href="#fir" transform="translate(427 186) scale(.77)"/>
      <use href="#fir" transform="translate(467 191) scale(.9)"/>
      <path d="M650 174l-4-19-10-15-6-1-6-4 10-3 2-7 4 5 8-4-4 7 9 9q15 3 32 1l6-5-1 8-5 11 5 13-3 1-7-14-4 3-6 13h-3l5-18-16 2-2 17h-3l1-16-9 17h-3l7-18z"/>
      <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" d="M638 132q-13-9-12-20m3 9-8-4m12 9 1-10m7 16q9-6 7-18m-2 10 7-6m-9 9-3-10"/>
      <path d="M360 62q11-1 17 5 6-9 19-10-13 5-18 15-6-7-18-10m45-20q8 0 12 4 5-6 14-6-9 3-14 10-3-5-12-8m-7 35q6 0 10 3 3-5 10-5-6 2-10 8-3-4-10-6"/>
    </g>
    <path fill="url(#fade)" d="M0 0h900v201H0z"/>
  </svg>;
}
