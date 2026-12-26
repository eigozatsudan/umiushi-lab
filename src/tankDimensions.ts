// World-space water volume. Keep feeding routes and camera targets just
// inside the glass, independently of the thickness of its decorative rim.
// Widen the footprint without scaling the animals, the reef or the water depth.
export const footprintScale=1.3
export const halfWidth=4.5*footprintScale
export const halfDepth=2.75*footprintScale
export const waterLevel=3.37
export const limitX=halfWidth-.01
export const limitZ=halfDepth-.01
