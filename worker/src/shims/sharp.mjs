export default () => {
  throw new Error('sharp is not available in a Worker; pictures are resized by Cloudflare Images');
};
