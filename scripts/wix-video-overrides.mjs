export const embeddedVideoOverrides = {
  "/apc-products": [
    {
      componentId: "comp-lfw7q1re",
      videoId: "ab07e4_c4fa2e775ba843febe06f15cb02cddf0",
      title: "What is a UPS?",
      controls: true,
      qualities: [
        {
          quality: "720p",
          url: "video/ab07e4_c4fa2e775ba843febe06f15cb02cddf0/720p/mp4/file.mp4",
        },
        {
          quality: "1080p",
          url: "video/ab07e4_c4fa2e775ba843febe06f15cb02cddf0/1080p/mp4/file.mp4",
        },
      ],
      pages: ["/apc-products"],
    },
  ],
  "/home": [
    {
      componentId: "comp-lakum6hr",
      videoId: "ab07e4_a4d23106193e4106a738fad44174142f",
      title: "Datacom technology solutions",
      controls: false,
      qualities: [
        {
          quality: "720p",
          url: "video/ab07e4_a4d23106193e4106a738fad44174142f/720p/mp4/file.mp4",
        },
        {
          quality: "1080p",
          url: "video/ab07e4_a4d23106193e4106a738fad44174142f/1080p/mp4/file.mp4",
        },
      ],
      pages: ["/home"],
    },
  ],
};

export const embeddedVideoAssets = Object.values(embeddedVideoOverrides).flat();
