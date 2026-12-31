/** The introduction on /about, written by hand. */
export const ME = {
  name: 'Theo Au-Yeung',
  /** Put the picture in public/about/ and its address here, such as '/about/theo.jpg'. */
  photo: '/about/headshot.png' as string | null,
  /** One string per paragraph. While there are none, nothing is shown. */
  biography: [
    'Welcome! I’m a senior at Rice University studying Sport Analytics and Statistics. I love data science and I love music, and Tay Music DB is where the two meet.',
    'Every year I look forward to the day Spotify Wrapped comes out, because it’s a chance to look back on a year of musical discovery. Music has always been special to me, as it is to so many people. What sets it apart is how closely it ties itself to memory, how a song or an artist can tie us back to a moment long after it has passed. Over time, your taste becomes a reflection of the life you’ve lived.',
    'I built Tay Music DB to explore my own life that way. It’s meant to be more than a dashboard: a full record of what I’ve listened to, and of the patterns and stories inside it. I hope you enjoy looking around.',
  ] as string[],
}
