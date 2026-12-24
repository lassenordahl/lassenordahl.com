const CopyWebpackPlugin = require("copy-webpack-plugin");
const BUILD = Date.now().toString(36);
const HtmlWebpackPlugin = require("html-webpack-plugin");
const MiniCSSExtractPlugin = require("mini-css-extract-plugin");
const path = require("path");
const webpack = require("webpack");

module.exports = {
  entry: {
    main: path.resolve(__dirname, "../src/script.js"),
    tasks: path.resolve(__dirname, "../src/tasks.js"),
    text: path.resolve(__dirname, "../src/text.js"),
    trains: path.resolve(__dirname, "../src/trains.js"),
    admin: path.resolve(__dirname, "../src/admin.js"),
    mountain: {
      import: path.resolve(__dirname, "../src/mountain/view.js"),
      filename: "tools/ski/bundle.js",
    },
    skier: {
      import: path.resolve(__dirname, "../src/skier/view.js"),
      filename: "tools/ski/poses/bundle.js",
    },
    "skier-play": {
      import: path.resolve(__dirname, "../src/skier/play.js"),
      filename: "tools/ski/play/bundle.js",
    },
    "skier-ski": {
      import: path.resolve(__dirname, "../src/skier/ski/view.js"),
      filename: "tools/ski/skis/bundle.js",
    },
    "skier-snow": {
      import: path.resolve(__dirname, "../src/skier/physics/snow/view.js"),
      filename: "tools/ski/snow/bundle.js",
    },
    "skier-ragdoll": {
      import: path.resolve(__dirname, "../src/skier/physics/body/view.js"),
      filename: "tools/ski/ragdoll/bundle.js",
    },
  },
  output: {
    hashFunction: "xxhash64",
    // Everything under /assets/ carries a content hash in its name, so
    // static/_headers lets browsers keep it for good.
    filename: "assets/[name].[contenthash].js",
    chunkFilename: "assets/[name].[contenthash].js",
    path: path.resolve(__dirname, "../public"),
    publicPath: "/",
  },
  devtool: "source-map",
  plugins: [
    new webpack.IgnorePlugin({ resourceRegExp: /^node:/ }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: path.resolve(__dirname, "../static"),
          // A tool page's bundle.js keeps its name from one build to the next, and browsers hold on to it
          // for hours, while the hashed chunks it loads are replaced by every deploy: an old bundle then asks
          // for chunks that are gone and the tool fails to start. The page itself is always fetched fresh,
          // so it names the bundle with this build's stamp and a new build is a new address.
          transform(content, file) {
            if (!/[\\/]static[\\/]tools[\\/].*\.html$/.test(file)) return content;
            return content.toString().replace(/(src="\.\/bundle\.js)(")/g, `$1?v=${BUILD}$2`);
          },
        },
        { from: path.resolve(__dirname, "../content"), to: "content" }
      ],
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "../src/index.html"),
      filename: 'index.html',
      chunks: ['main'],
      minify: true,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "../src/tasks.html"),
      filename: 'tasks.html',
      chunks: ['tasks'],
      minify: true,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "../src/text.html"),
      filename: 'text.html',
      chunks: ['text'],
      minify: true,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "../src/trains.html"),
      filename: 'trains.html',
      chunks: ['trains'],
      minify: true,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "../src/admin.html"),
      filename: 'admin.html',
      chunks: ['admin'],
      minify: true,
    }),
    new MiniCSSExtractPlugin({
      filename: "assets/[name].[contenthash].css",
      chunkFilename: "assets/[name].[contenthash].css",
    }),
  ],
  module: {
    rules: [
      // JS
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: ["babel-loader"],
      },
      // HTML
      {
        test: /\.(html)$/,
        use: ["html-loader"],
      },

      // GLSL
      {
        test: /\.(glsl|frag|vert)$/,
        use: [require.resolve("raw-loader"), require.resolve("glslify-loader")],
      },

      // Plain text (bullets.txt, etc.) — import as raw string.
      {
        test: /\.txt$/,
        type: "asset/source",
      },

      // CSS
      {
        test: /\.css$/,
        use: [MiniCSSExtractPlugin.loader, "css-loader"],
      },

      // Images
      {
        test: /\.(jpg|png|gif|svg|webp|avif)$/,
        type: "asset/resource",
        generator: {
          filename: "assets/images/[hash][ext]",
        },
      },

      // Files (pdf)
      {
        test: /\.(pdf)$/,
        type: "asset/resource",
        generator: {
          filename: "assets/[hash][ext]",
        },
      },

      // WebAssembly and data a blog app fetches by URL
      {
        test: /[\\/]blog[\\/]apps[\\/].*\.(wasm|bin)$/,
        type: "asset/resource",
        generator: {
          filename: "assets/[hash][ext]",
        },
      },

      // Fonts
      {
        test: /\.(ttf|eot|woff|woff2)$/,
        type: "asset/resource",
        generator: {
          filename: "assets/fonts/[hash][ext]",
        },
      },
    ],
  },
};
