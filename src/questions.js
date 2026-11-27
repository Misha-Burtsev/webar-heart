const names = {
  'right-atrium': 'Правое предсердие',
  'left-atrium': 'Левое предсердие',
  'right-ventricle': 'Правый желудочек',
  'left-ventricle': 'Левый желудочек',
  'tricuspid-valve': 'Трёхстворчатый клапан',
  'mitral-valve': 'Митральный клапан',
  'pulmonary-valve': 'Клапан лёгочного ствола',
  'aortic-valve': 'Аортальный клапан',
};

const chambers = ['right-atrium', 'left-atrium', 'right-ventricle', 'left-ventricle'];
const valves = ['tricuspid-valve', 'mitral-valve', 'pulmonary-valve', 'aortic-valve'];

function question(target, choices, framing, explanation) {
  return { target, choices, framing, explanation };
}

export const questions = [
  question('mitral-valve', valves, { mode: 'section', depth: -0.017, yaw: -18, pitch: 13 },
    'Через митральный клапан кровь поступает из левого предсердия в левый желудочек.'),
  question('right-ventricle', chambers, { mode: 'section', depth: 0.026, yaw: 14, pitch: -6 },
    'Правый желудочек выталкивает кровь в лёгочный ствол.'),
  question('tricuspid-valve', [valves[3], valves[2], valves[0], valves[1]], { mode: 'section', depth: 0.005, yaw: 24, pitch: 10 },
    'Трёхстворчатый клапан находится между правым предсердием и правым желудочком.'),
  question('left-atrium', [chambers[2], chambers[0], chambers[3], chambers[1]], { mode: 'whole', depth: 0.005, yaw: 158, pitch: 0 },
    'В левое предсердие кровь поступает из лёгких по лёгочным венам.'),
  question('aortic-valve', [valves[3], valves[0], valves[1], valves[2]], { mode: 'section', depth: -0.011, yaw: -13, pitch: 22 },
    'Через аортальный клапан кровь выходит из левого желудочка в аорту.'),
  question('right-atrium', [chambers[1], chambers[2], chambers[0], chambers[3]], { mode: 'whole', depth: 0.019, yaw: 34, pitch: -5 },
    'В правое предсердие кровь поступает, в частности, по верхней и нижней полым венам.'),
  question('pulmonary-valve', [valves[1], valves[3], valves[0], valves[2]], { mode: 'section', depth: 0.019, yaw: 15, pitch: 19 },
    'Клапан лёгочного ствола открывается при выбросе крови из правого желудочка.'),
  question('left-ventricle', [chambers[3], chambers[0], chambers[1], chambers[2]], { mode: 'section', depth: 0.018, yaw: -14, pitch: -3 },
    'Левый желудочек выталкивает кровь в аорту.'),
];

export { names };
