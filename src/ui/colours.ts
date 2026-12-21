/** The colours of the coverage, and the light the model is drawn in with them. */
export const COLOURS = {
  /** Seen by no camera; then by 1, 2, 3 and 4 or more, in one hue from light to dark. */
  missed: '#f4560a',
  seen: ['#ecf1f5', '#cadbee', '#a3c3e5', '#7ca7d7'],
  /** With no coverage to show. */
  plain: '#dcdee1',
  /** Light from all round, how far hollows are kept from it, and light from one side. */
  ambient: 0.56,
  hollows: 0.9,
  key: 0.55,
  /** Where that comes from: right, up, towards the eye. */
  from: [-0.5, 0.65, 0.6],
  /** How much darker the surface gets as it turns away from the eye. */
  edge: 0.35,
} as const;
