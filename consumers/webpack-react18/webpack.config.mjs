import MiniCssExtractPlugin from 'mini-css-extract-plugin';

export default {
  mode: 'production',
  entry: './src/index.js',
  output: { clean: true },
  module: {
    rules: [
      { test: /\.css$/, use: [MiniCssExtractPlugin.loader, 'css-loader'] },
      { test: /\.scss$/, use: [MiniCssExtractPlugin.loader, 'css-loader', 'sass-loader'] },
    ],
  },
  plugins: [new MiniCssExtractPlugin()],
  // The first chunk (React, Tiptap, ProseMirror and the editor) and the editor's lazy emoji
  // data are past webpack's size hints on their own.
  performance: { hints: false },
};
