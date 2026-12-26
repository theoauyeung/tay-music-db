/**
 * The records on the homepage, shuffled on every visit. Chosen by hand: nothing
 * here comes from the listening statistics.
 *
 * To change the selection, edit this list. Any length works, as covers load just ahead
 * of their turn, but each record adds three seconds to the loop. `cover` is an image from a host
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
  /** The side to keep when a cover is not quite square. */
  keep?: 'left' | 'right'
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
    title: 'Discovery', artist: 'Daft Punk', year: 2001,
    cover: apple('Music221/v4/fd/4a/77/fd4a77db-0ebc-d043-41a2-f32fa1bb0fb4/dj.qrikkdwj.jpg'),
    label: '#8E979C', labelInk: '#15171A', wash: '#E9EAEB',
    blur: 'data:image/webp;base64,UklGRlYAAABXRUJQVlA4IEoAAAAwAgCdASoOAA4AAwBSJaQAD45QeDqjKkAEAAD++uzUlGDrHQsFX/VT0kXiIFNDecz40S4hzC0e57abEeOc0t1ir6pfr2LYUgAAAA==',
  },
  {
    title: 'Modal Soul', artist: 'Nujabes', year: 2005,
    cover: 'https://cdn-images.dzcdn.net/images/cover/df84078a237cfcc1632b2e1e3796b9c6/920x920-000000-75-0-0.jpg', zoom: 1.15,
    label: '#BF4230', labelInk: '#FBF1EA', wash: '#F3E8E1',
    blur: 'data:image/webp;base64,UklGRlYAAABXRUJQVlA4IEoAAADwAQCdASoOAA4AAwBSJbACdAEPQ/oPQAAA+6XVX6bIm6cEWS/vkHhTNammHkckjMG7eTOfjbODnaBMC87cTXtB/J+IP/ywtl4AAA==',
  },
  {
    title: 'The Stone Roses', artist: 'The Stone Roses', year: 1989,
    cover: apple('Features115/v4/de/bd/71/debd715a-d49b-1ec8-6b4d-bf3f25e0e90b/dj.rldpqukx.jpg'),
    label: '#C2A04A', labelInk: '#26281F', wash: '#EBEDE2',
    blur: 'data:image/webp;base64,UklGRmIAAABXRUJQVlA4IFYAAADQAQCdASoOAA4AAwBSJYgCdACoZeEIgADcxxln8+lb+O8gdroqG5OEIS3LM8m8bSX7mSGsBgrQM9klJjtKPddOWiU9X785PzxLGBtSBaEg+lqUc8g8AA==',
  },
  {
    title: 'Blonde', artist: 'Frank Ocean', year: 2016,
    cover: apple('Music115/v4/bb/45/68/bb4568f3-68cd-619d-fbcb-4e179916545d/BlondCover-Final.jpg'),
    label: '#4F7A4E', labelInk: '#F1F2EC', wash: '#EDEEEA',
    blur: 'data:image/webp;base64,UklGRmAAAABXRUJQVlA4IFQAAAAQAgCdASoOAA4AAwBSJZwCw7EXu3NwYEmwAP72Ri5CxwT3uo/2QLfs3d7Hei8Wyk8cniKe4fuLth8jNM9YDDa53b+IXVnuHX7CmGm00NxYg/W0FAA=',
  },
  {
    title: 'Abbey Road', artist: 'The Beatles', year: 1969,
    cover: apple('Music112/v4/df/db/61/dfdb615d-47f8-06e9-9533-b96daccc029f/18UMGIM31076.rgb.jpg'),
    label: '#4E6961', labelInk: '#EEF1EC', wash: '#E8EDEB',
    blur: 'data:image/webp;base64,UklGRoQAAABXRUJQVlA4IHgAAAAQAgCdASoOAA4AAwBSJQBOgMWWl0uXliIAAP71zxiu3fA6i3aKzr/zK0nW39cFRzffeu9UEPEm5ifcYJOCTGHdCda4udLQlAPgb3qAqXt3jI3Y9Bl3UqVcfslx0d+JR0UHi67epUrqT5SQr63rPJ8+cDJyojYvgAA=',
  },
  {
    title: 'Not Waving, But Drowning', artist: 'Loyle Carner', year: 2019,
    cover: apple('Music116/v4/d4/ee/4d/d4ee4dba-edc3-d2a4-e8b2-7464405afa04/19UMGIM00624.rgb.jpg'),
    label: '#C4695A', labelInk: '#FBF0EA', wash: '#E8EBEB',
    blur: 'data:image/webp;base64,UklGRjYAAABXRUJQVlA4ICoAAADQAQCdASoOAA4AAwBSJZwAAubhkLuyBAD+FI4kZCr8mpRj/8EqEQuXgAA=',
  },
  {
    title: 'Racing Mount Pleasant', artist: 'Racing Mount Pleasant', year: 2025,
    cover: apple('Music211/v4/b9/2d/4b/b92d4b0b-d8d8-fdee-b14b-2a9de71e1b2d/198704605284_Cover.jpg'),
    label: '#A93A34', labelInk: '#F5EFE8', wash: '#EFEDE8',
    blur: 'data:image/webp;base64,UklGRjIAAABXRUJQVlA4ICYAAACwAQCdASoOAA4AAwBSJZQAAude1zzAAP73BPqg0yTqiC3ZJqAAAA==',
  },
  {
    title: 'Metaphorical Music', artist: 'Nujabes', year: 2003,
    cover: apple('Music124/v4/f3/20/32/f3203208-39f4-3d87-2bfb-918d7593bc38/HPD4.jpg'),
    label: '#A85A3A', labelInk: '#FAF1E6', wash: '#F1EDE1',
    blur: 'data:image/webp;base64,UklGRoYAAABXRUJQVlA4IHoAAABwAgCdASoOAA4AAwBSJbACdAYwJa+qv/QGPwAAAP73/4UGZoPNb0gMvhkw5fDpFSGeZSeuL4oGeAOUIwrN2FNUMbjrTgEf8mY1d3x5Bmi1bZfmYR/MEb7nCHmLoO0/6y1BUQh0ytBhtt4Lu1bzxir/IXEj8jaG4WdoAA==',
  },
  {
    title: 'The Queen Is Dead', artist: 'The Smiths', year: 1986,
    cover: apple('Music125/v4/1a/e8/70/1ae870c3-b402-096b-c4c4-8022af5a2ed9/745099189662.jpg'),
    label: '#C98078', labelInk: '#26332A', wash: '#E8ECE6',
    blur: 'data:image/webp;base64,UklGRkoAAABXRUJQVlA4ID4AAACQAQCdASoOAA4AAwBSJZQCw7B+8gAA/tDvoTaTx5rwWxuvkkIQnsnAjgzYpolX3hykJhtio3goNdc3LYTgAA==',
  },
  {
    title: 'We Will Always Love You', artist: 'The Avalanches', year: 2020,
    cover: apple('Music115/v4/5d/5f/a7/5d5fa749-4edf-a628-61e2-a75d6d94de4b/20UMGIM73870.rgb.jpg'),
    label: '#2B3A7C', labelInk: '#DDF0EA', wash: '#E6ECEE',
    blur: 'data:image/webp;base64,UklGRm4AAABXRUJQVlA4IGIAAADwAQCdASoOAA4AAwBSJbACdADz9+LkcgAA/vXkcjKIiYWvDPXC/y687P/H+eaC7+X6CM467rztdpO64vVDSK706ul8IB+dtu2mC8Y3/JDRWj+FDlEpstZFfNCulr9vnHGAAA==',
  },
  {
    title: 'Ants From Up There', artist: 'Black Country, New Road', year: 2022,
    cover: apple('Music221/v4/8f/6a/c6/8f6ac6c6-5bcd-fa25-94f2-fd9922725215/5054429151442.png'),
    label: '#9B6837', labelInk: '#F8F0E2', wash: '#F1E8DB',
    blur: 'data:image/webp;base64,UklGRk4AAABXRUJQVlA4IEIAAACwAQCdASoOAA4AAwBSJbACdADuKeCAAP2M5+juk1wBvRR66cNj+nEDOTT4k/99yMx8zPIMvRX2L8/OLSJ+VkvAAAA=',
  },
  {
    title: '(What’s the Story) Morning Glory?', artist: 'Oasis', year: 1995,
    cover: apple('Music125/v4/34/2e/cb/342ecb17-ef19-816a-4ce5-e60b9ceec161/5051961073164.jpg'),
    label: '#4A4742', labelInk: '#F0EEE7', wash: '#ECEDE9',
    blur: 'data:image/webp;base64,UklGRnAAAABXRUJQVlA4IGQAAAAQAgCdASoOAA4AAwBSJZQAD43wGwVkDRAAAP4IgANtf1FirVtbcSl1kJGAmFjmWpSEXwAxatG9yDzbK8ry0CI4P1lN4hgAP+TwNKR/m/pcYXGLfnVfyyigNE1CvqQk1RygoAAA',
  },
  {
    title: 'Let’s Start Here.', artist: 'Lil Yachty', year: 2023,
    cover: apple('Music116/v4/03/80/6d/03806de7-553e-5a86-0734-b3e32e7eef7f/22UM1IM13153.rgb.jpg'),
    label: '#6B2A30', labelInk: '#F1E6E1', wash: '#EEE7E6',
    blur: 'data:image/webp;base64,UklGRn4AAABXRUJQVlA4IHIAAAAwAgCdASoOAA4AAwBSJZgCdAYwnujRa2CmhgD+9e7beeAXQWRShEP7zNCtzHNAvZ+QmXYCs6NiDS7RFIvPfHoNsAhvIetLViy/bzDVuO2rt5Ui22Ixd/EcBM/Ic56XZiYWlfrQGgjQl6MfSU2KLAAJIAA=',
  },
  {
    title: 'Luv(sic) Hexalogy', artist: 'Nujabes', year: 2015,
    cover: apple('Music124/v4/cf/cb/2b/cfcb2b72-c7a5-b4af-e227-46d341a3e3f2/Luv_sic_Hexjaket.jpg'), keep: 'left',
    label: '#6F7F4C', labelInk: '#F8F6E4', wash: '#EFEEDF',
    blur: 'data:image/webp;base64,UklGRm4AAABXRUJQVlA4IGIAAACQAQCdASoOAA4AAwBSJbACsAEKFdgA/vcXV3FbnthpPil7gEb1a/Qb4hlPWaRKmZHj/MyXr+qP0sLTbyNBsFuFA/D7MzqAS/v8Qm7qs2TZrNnmWT/PSFodazxOcgAh7HgAAA==',
  },
  {
    title: 'The New Abnormal', artist: 'The Strokes', year: 2020,
    cover: apple('Music115/v4/62/a6/ff/62a6ff2a-95c9-5302-31f4-2dcca9e40323/886448281085.jpg'),
    label: '#D39A2C', labelInk: '#1D2324', wash: '#E7EDEC',
    blur: 'data:image/webp;base64,UklGRnwAAABXRUJQVlA4IHAAAACQAQCdASoOAA4AAwBSJbACdACm9WgA+QkWNucmqfcadc43CEPFO58OzNju+npb20Pq0WxUMmnZegegCSZwxdX5vftD4LKqq28ZaYNRebbZ7mSuNM/ug5sF/0zhp0vaWZWABjx7ZBO4fwDeuqT/dEAA',
  },
  {
    title: 'hopefully !', artist: 'Loyle Carner', year: 2025,
    cover: apple('Music221/v4/db/34/71/db34712a-90c0-96b4-3573-6e87e89c2726/25UMGIM06913.rgb.jpg'),
    label: '#A35F3C', labelInk: '#F8EEE4', wash: '#F1EAE2',
    blur: 'data:image/webp;base64,UklGRnoAAABXRUJQVlA4IG4AAAAwAgCdASoOAA4AAwBSJYgCdH8AE4NeVH89BAD5C+tnUdSNbhG5mHyNi3kQD/DyCeOxrFzOQfd6L1p6QP3WVn66HY1I/qiLTixqwRqsg2NTTDCkqoKN9w+LLJSQRfiYX/MzYDfcmsOglCiqvTPgAA==',
  },
  {
    title: 'In Rainbows', artist: 'Radiohead', year: 2007,
    cover: apple('Music126/v4/dd/50/c7/dd50c790-99ac-d3d0-5ab8-e3891fb8fd52/634904032463.png'),
    label: '#D08A2E', labelInk: '#22170F', wash: '#F2EBDC',
    blur: 'data:image/webp;base64,UklGRooAAABXRUJQVlA4IH4AAAAwAgCdASoOAA4AAwBSJbACdAD+csPQGmrBUAD+8R4I0ES/HHcu8oDGTxGJiCjfiZUmisILF3V4EUhfjPubK//P+4ubQ9HJBm08EN0XsPuLTgI5PINoUqXsDnreRmqFm88/Xd1/UGwMbEZSkmqEFR3EvotY20ZriPlt+PjtAAA=',
  },
  {
    title: 'Shore', artist: 'Fleet Foxes', year: 2020,
    cover: apple('Music125/v4/29/1a/72/291a72d8-d951-2de7-eec4-1492f718c4e7/0045778844463.png'),
    label: '#5F5C5A', labelInk: '#F3EADD', wash: '#EEEAE4',
    blur: 'data:image/webp;base64,UklGRkYAAABXRUJQVlA4IDoAAADQAQCdASoOAA4AA4BaJZQAAsedr6h8AADiXT+zuynsqyGNy01issS0jY+MSk4G/mhVC76xgludsAAA',
  },
  {
    title: 'Rubber Soul', artist: 'The Beatles', year: 1965,
    cover: apple('Music221/v4/f4/d7/89/f4d78985-3e01-130c-feea-a7713987eb8d/13UMGIM63866.rgb.jpg'),
    label: '#C4622A', labelInk: '#FBF0E2', wash: '#E8ECE4',
    blur: 'data:image/webp;base64,UklGRoAAAABXRUJQVlA4IHQAAAAQAgCdASoOAA4AA4BaJagCdADpK5OamuMAAP7AbbfdyCNmoYV1P6r5cjSUGJXqn5+czMQia9HdVFuKeBVp1pmCIt1FDoEgStDdHJVIi9Lvgii0N2L7c4TL5g9UnY9TC+hB92N07Q65S73jJZpTe8hGKRsgAA==',
  },
  {
    title: 'OK Computer', artist: 'Radiohead', year: 1997,
    cover: apple('Music116/v4/07/60/ba/0760ba0f-148c-b18f-d0ff-169ee96f3af5/634904078164.png'),
    label: '#98B9CA', labelInk: '#17212A', wash: '#E8EEF0',
    blur: 'data:image/webp;base64,UklGRmYAAABXRUJQVlA4IFoAAADwAQCdASoOAA4AA4BaJQBOgBbKvz84l6AA/vcXMM2VTE3ZZ/tBRjm6mVSV1MSh+l+sXDEn8xr6k1Bdi/mYEPKfGBcxS01y52ONFQCls8YwTMRnILQNkeHkAAA=',
  },
  {
    title: 'No Bad Memories', artist: 'The Avalanches', year: 2026,
    cover: apple('Music221/v4/ba/f2/3c/baf23ce1-3ebc-f950-024e-52d9b38e62e1/26UMGIM98135.rgb.jpg'),
    label: '#4A58A8', labelInk: '#F2F2F2', wash: '#EDEDEC',
    blur: 'data:image/webp;base64,UklGRlgAAABXRUJQVlA4IEwAAAAQAgCdASoOAA4AA4BaJZQAAueJVWaBg7AAAP73DzFp5nU4k+9pJQdK1vZEsmu/rdI2/UY3LtVBfIZNCRnu2u3/EDGLRk6jtC3kJUAA',
  },
  {
    title: 'Imaginal Disk', artist: 'Magdalena Bay', year: 2024,
    cover: apple('Music221/v4/8f/e3/6c/8fe36c7a-d280-2d0e-8e67-4ee0fd4523cd/810090095448.png'),
    label: '#3E759B', labelInk: '#F3F7F9', wash: '#E6EDF0',
    blur: 'data:image/webp;base64,UklGRnQAAABXRUJQVlA4IGgAAABQAgCdASoOAA4ABABoJbACdAD7hBPiGv/riQAA+5GoL3pq4VB3KZX9qU2nTTu4Me9l1XEu+Kw1dY70dv1ogRGw6JmAgZownFLv/VKxXq0QoE415qywm5Ve069whUvW19PL+0z3DWwAAA==',
  },
]
