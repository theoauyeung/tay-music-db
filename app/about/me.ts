/** The introduction on /about, written by hand. */
export const ME = {
  name: 'Theo Au-Yeung',
  /** Put the picture in public/about/ and its address here, such as '/about/theo.jpg'. */
  photo: '/about/headshot.png' as string | null,
  /** One string per paragraph. While there are none, nothing is shown. */
  biography: [
    'Welcome! I’m a senior at Rice University studying Sport Analytics and Statistics. I created TAY Music DB to merge my passions for data science and music.',
    'Every year I look forward to Spotify Wrapped as an opportunity to look back on a year of musical discovery. Music has always been special to me, as it is to so many people. Specifically, music has always tied closely to many fond memories, helping me relive moments from the past. Over time, my taste has become a reflection of the life I’ve lived.',
    'I built Tay Music DB to explore my own life that way. It’s meant to be more than a dashboard: a full record of what I’ve listened to, and of the patterns and stories inside it. I hope you enjoy looking around.',
  ] as string[],
}
