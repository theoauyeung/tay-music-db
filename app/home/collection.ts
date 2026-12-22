/**
 * The records on the homepage, in the order they appear. Chosen by hand: nothing
 * here comes from the listening statistics.
 *
 * To change the selection, edit this list. `cover` is an image from a host
 * in data/artwork/hosts.ts. The colours are picked by eye from the cover:
 *   label     the paper label in the middle of the record
 *   labelInk  the lettering on it
 *   wash      the page behind the record; keep it close to the ivory (#F7F5EF)
 */
export interface CollectionRecord {
  title: string
  artist: string
  /** First release, not the reissue the cover image may come from. */
  year: number
  cover: string
  /** Enlarges a cover whose file has blank bars above and below; the left edge is cropped. */
  zoom?: number
  /** A 14-pixel copy, shown blurred until the cover arrives. Optional. */
  blur?: string
  label: string
  labelInk: string
  wash: string
}

export const CAPTION = 'Records that stay with me'

// Apple's own WebP copies: about 100 KB each, sharp enough for a 400-pixel sleeve on any screen
const apple = (path: string) => `https://is1-ssl.mzstatic.com/image/thumb/${path}/800x800bb.webp`

export const COLLECTION: CollectionRecord[] = [
  {
    title: 'Definitely Maybe', artist: 'Oasis', year: 1994,
    cover: apple('Music124/v4/00/af/e3/00afe365-35f8-04cb-379a-e12abead71cd/5051961070132.jpg'),
    label: '#3F6469', labelInk: '#F3EBDD', wash: '#F0E9DB',
    blur: 'data:image/webp;base64,UklGRoYAAABXRUJQVlA4IHoAAAAwAgCdASoOAA4AAwBSJagCdAYwTmnCC2MZAAD8j60SAUT3xSmP8V9/DHqitEsVMppGzBXlDb6dmykbfB/1PvUNq2elgnkrBUUmZRHvMAfBSSKg7Hgw2Ed87oavgnEcZwT5dlIbzHjXd5YjBbTyDH0NVzKMjUH4BZAAAA==',
  },
  {
    title: 'The Stone Roses', artist: 'The Stone Roses', year: 1989,
    cover: apple('Features115/v4/de/bd/71/debd715a-d49b-1ec8-6b4d-bf3f25e0e90b/dj.rldpqukx.jpg'),
    label: '#C2A04A', labelInk: '#26281F', wash: '#EBEDE2',
    blur: 'data:image/webp;base64,UklGRmIAAABXRUJQVlA4IFYAAADQAQCdASoOAA4AAwBSJYgCdACoZeEIgADcxxln8+lb+O8gdroqG5OEIS3LM8m8bSX7mSGsBgrQM9klJjtKPddOWiU9X785PzxLGBtSBaEg+lqUc8g8AA==',
  },
  {
    title: 'Modal Soul', artist: 'Nujabes', year: 2005,
    cover: 'https://cdn-images.dzcdn.net/images/cover/df84078a237cfcc1632b2e1e3796b9c6/920x920-000000-75-0-0.jpg', zoom: 1.15,
    label: '#BF4230', labelInk: '#FBF1EA', wash: '#F3E8E1',
    blur: 'data:image/webp;base64,UklGRlYAAABXRUJQVlA4IEoAAADwAQCdASoOAA4AAwBSJbACdAEPQ/oPQAAA+6XVX6bIm6cEWS/vkHhTNammHkckjMG7eTOfjbODnaBMC87cTXtB/J+IP/ywtl4AAA==',
  },
  {
    title: 'Abbey Road', artist: 'The Beatles', year: 1969,
    cover: apple('Music112/v4/df/db/61/dfdb615d-47f8-06e9-9533-b96daccc029f/18UMGIM31076.rgb.jpg'),
    label: '#4E6961', labelInk: '#EEF1EC', wash: '#E8EDEB',
    blur: 'data:image/webp;base64,UklGRoQAAABXRUJQVlA4IHgAAAAQAgCdASoOAA4AAwBSJQBOgMWWl0uXliIAAP71zxiu3fA6i3aKzr/zK0nW39cFRzffeu9UEPEm5ifcYJOCTGHdCda4udLQlAPgb3qAqXt3jI3Y9Bl3UqVcfslx0d+JR0UHi67epUrqT5SQr63rPJ8+cDJyojYvgAA=',
  },
  {
    title: 'Racing Mount Pleasant', artist: 'Racing Mount Pleasant', year: 2025,
    cover: apple('Music211/v4/b9/2d/4b/b92d4b0b-d8d8-fdee-b14b-2a9de71e1b2d/198704605284_Cover.jpg'),
    label: '#A93A34', labelInk: '#F5EFE8', wash: '#EFEDE8',
    blur: 'data:image/webp;base64,UklGRjIAAABXRUJQVlA4ICYAAACwAQCdASoOAA4AAwBSJZQAAude1zzAAP73BPqg0yTqiC3ZJqAAAA==',
  },
  {
    title: 'Ants From Up There', artist: 'Black Country, New Road', year: 2022,
    cover: apple('Music221/v4/8f/6a/c6/8f6ac6c6-5bcd-fa25-94f2-fd9922725215/5054429151442.png'),
    label: '#9B6837', labelInk: '#F8F0E2', wash: '#F1E8DB',
    blur: 'data:image/webp;base64,UklGRk4AAABXRUJQVlA4IEIAAACwAQCdASoOAA4AAwBSJbACdADuKeCAAP2M5+juk1wBvRR66cNj+nEDOTT4k/99yMx8zPIMvRX2L8/OLSJ+VkvAAAA=',
  },
  {
    title: 'Let’s Start Here.', artist: 'Lil Yachty', year: 2023,
    cover: apple('Music116/v4/03/80/6d/03806de7-553e-5a86-0734-b3e32e7eef7f/22UM1IM13153.rgb.jpg'),
    label: '#6B2A30', labelInk: '#F1E6E1', wash: '#EEE7E6',
    blur: 'data:image/webp;base64,UklGRn4AAABXRUJQVlA4IHIAAAAwAgCdASoOAA4AAwBSJZgCdAYwnujRa2CmhgD+9e7beeAXQWRShEP7zNCtzHNAvZ+QmXYCs6NiDS7RFIvPfHoNsAhvIetLViy/bzDVuO2rt5Ui22Ixd/EcBM/Ic56XZiYWlfrQGgjQl6MfSU2KLAAJIAA=',
  },
  {
    title: 'In Rainbows', artist: 'Radiohead', year: 2007,
    cover: apple('Music126/v4/dd/50/c7/dd50c790-99ac-d3d0-5ab8-e3891fb8fd52/634904032463.png'),
    label: '#D08A2E', labelInk: '#22170F', wash: '#F2EBDC',
    blur: 'data:image/webp;base64,UklGRooAAABXRUJQVlA4IH4AAAAwAgCdASoOAA4AAwBSJbACdAD+csPQGmrBUAD+8R4I0ES/HHcu8oDGTxGJiCjfiZUmisILF3V4EUhfjPubK//P+4ubQ9HJBm08EN0XsPuLTgI5PINoUqXsDnreRmqFm88/Xd1/UGwMbEZSkmqEFR3EvotY20ZriPlt+PjtAAA=',
  },
]
