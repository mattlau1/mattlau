import React, { useEffect } from "react";

export const Unavailable: React.FC = () => {
  useEffect(() => {
    document.title = "Matthew Lau | Temporarily Unavailable";
  }, []);

  return (
    <section className="relative my-64 md:mb-64 sm:mb-20 xs:py-0">
      <div className="max-w-6xl py-12 mx-auto px-4 sm:px-6">
        <div className="text-center pb-12 md:pb-16">
          <h1 className="text-5xl md:text-6xl font-extrabold leading-tighter tracking-tighter mb-4">
            <span className="bg-clip-text text-white about-title linear-gradient">
              Taking a short break
            </span>
          </h1>
          <p className="text-xl text-gray-100 max-w-3xl mx-auto">
            Short links and the link shortener are paused for now. The rest of the site still works, and the link will
            work again once the service is back. Please try again later.
          </p>
        </div>
      </div>
    </section>
  );
};
