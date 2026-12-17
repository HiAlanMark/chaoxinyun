import { useId } from 'react'

export function ProductMark({ kind }: { kind: number }) {
  const id = useId().replaceAll(':', '')
  const paint = (n: number) => `url(#${id}${n})`
  return (
    <svg
      width='42'
      height='44'
      viewBox='0 0 48 48'
      aria-hidden='true'
      fill='none'
    >
      <defs>
        <linearGradient id={`${id}0`} x1='0' x2='1' y1='0' y2='1'>
          <stop stopColor='#53B4FF' />
          <stop offset='.6' stopColor='#246FFF' />
          <stop offset='1' stopColor='#1439DD' />
        </linearGradient>
        <linearGradient id={`${id}1`} x1='0' x2='1' y1='0' y2='1'>
          <stop stopColor='#F6FDFF' />
          <stop offset='.6' stopColor='#A1CDFF' />
          <stop offset='1' stopColor='#618BFF' />
        </linearGradient>
        <linearGradient id={`${id}2`} x1='0' x2='1' y1='0' y2='1'>
          <stop stopColor='#9EE5FF' />
          <stop offset='.55' stopColor='#4E9BFF' />
          <stop offset='1' stopColor='#2659FF' />
        </linearGradient>
      </defs>
      {kind === 0 && (
        <g stroke='#fff' strokeWidth='.9' strokeLinejoin='round'>
          <path d='m3 32 21-11 21 11-21 12Z' fill={paint(1)} />
          <path d='m4 25 20-11 20 11v4L24 40 4 29Z' fill={paint(0)} />
          <path d='m4 25 20-11 20 11-20 11Z' fill={paint(2)} />
          <path d='m6 16 18-11 18 11v7L24 33 6 23Z' fill={paint(0)} />
          <path d='M24 5 6 16l18 10 18-10Z' fill={paint(1)} />
          <path d='m15 16 9-6 9 6-9 5Z' fill={paint(0)} />
          <path d='M24 26v7' />
        </g>
      )}
      {kind === 1 && (
        <g>
          <path
            d='M6 11q0-5 5-5h20q5 0 5 5v14q0 5-5 5H16L7 36Z'
            fill={paint(1)}
          />
          <path
            d='M12 18q0-5 5-5h21q5 0 5 5v15q0 5-5 5h-1v5l-9-5H17q-5 0-5-5Z'
            fill={paint(0)}
            stroke='#fff'
          />
          <path
            d='M24 17q0 8-8 8 8 0 8 9 0-9 9-9-9 0-9-8ZM35 17q0 4-4 4 4 0 4 5 0-5 5-5-5 0-5-4Z'
            fill='white'
          />
        </g>
      )}
      {kind === 2 && (
        <g>
          <path d='M5 10a4 4 0 0 1 4-4h25l4 4v26L7 40Z' fill={paint(1)} />
          <rect
            x='5'
            y='12'
            width='38'
            height='29'
            rx='4'
            fill={paint(0)}
            stroke='white'
          />
          <path d='M6 18h36' stroke='#AECFFF' />
          <circle cx='17' cy='29' r='4.5' stroke='white' strokeWidth='3' />
          <path
            d='M22 29h12v4m-6-4v3'
            stroke='white'
            strokeWidth='3'
            strokeLinejoin='round'
          />
        </g>
      )}
      {kind === 3 && (
        <g stroke='white' strokeLinejoin='round' strokeWidth='.75'>
          <path d='m2 32 16-9 27 11-17 11Z' fill={paint(1)} />
          {[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(${7 + n * 11} ${20 - n * 8})`}>
              <path
                d={`M0 3 7 0l5 3v${10 + n * 9}l-7 4-5-3Z`}
                fill={paint(n === 2 ? 0 : 2)}
              />
              <path d='m0 3 7-3 5 3-7 4Z' fill={paint(1)} />
              <path d={`M5 7v${10 + n * 9}`} />
            </g>
          ))}
        </g>
      )}
    </svg>
  )
}

export function EmptyBox({ label }: { label: string }) {
  return (
    <div className='cxc-blank' role='status'>
      <svg
        width='94'
        height='82'
        viewBox='0 0 94 82'
        fill='none'
        aria-hidden='true'
      >
        <g stroke='#cad8ee' strokeLinejoin='round'>
          <path
            d='M32 36C23 25 48 21 38 28S32 18 48 11'
            strokeDasharray='2 2'
          />
          <path d='M43 9 63 3 55 17 50 12Z' fill='#e3ecfa' />
          <path d='m50 12 13-9-16 6Z' fill='#b9cde8' />
          <path
            d='M16 34h60v31a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5Z'
            fill='#f9fbff'
          />
          <path
            d='M63 34v30a6 6 0 0 1-6 6h14a5 5 0 0 0 5-5V34Z'
            fill='#e2ebf7'
          />
          <path d='M16 34h47l-9 17H7Zm47 0h14l9 17H71Z' fill='#fbfdff' />
          <path
            d='M20 55h15M20 60h9M20 65h6'
            strokeWidth='2.3'
            strokeLinecap='round'
          />
        </g>
      </svg>
      <span>{label}</span>
    </div>
  )
}
