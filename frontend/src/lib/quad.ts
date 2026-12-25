/** Four corners of a sheet as fractions of the photo: top left, top right, bottom right, bottom left. */
export type Quad = [number, number][]
export const START: Quad = [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]]

export const isConvex = (q: Quad) => q.every((a, i) => {
  const b = q[(i + 1) % 4], c = q[(i + 2) % 4]
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0.0005
})
