module.exports = {
  root: true,
  extends: ['expo'],
  settings: {
    'import/resolver': {
      typescript: {
        extensions: ['.native.ts', '.native.tsx', '.ts', '.tsx', '.web.ts', '.web.tsx', '.js', '.json', '.d.ts'],
      },
    },
  },
};
