import React, { useEffect } from "react";
import { useParams } from "react-router";

interface ParamTypes {
  shortURL: string;
}

// Fallback only: short links are normally redirected before the React app loads
// (Amplify rewrite -> backend /r/:code). If a request still lands here, hand it
// straight to the backend, which counts the click and issues the 302.
export const ShortURL: React.FC = () => {
  const { shortURL } = useParams<ParamTypes>();

  useEffect(() => {
    const api = process.env.REACT_APP_API || "http://localhost:5000";
    window.location.replace(`${api}/r/${encodeURIComponent(shortURL)}`);
  }, [shortURL]);

  return (
    <section className="relative my-64 md:mb-64 sm:mb-20 xs:py-0">
      <div className="max-w-6xl py-12 mx-auto px-4 sm:px-6">
        <div className="text-center pb-12 md:pb-16">
          <h1 className="text-5xl md:text-6xl font-extrabold leading-tighter tracking-tighter mb-4">
            <span className="bg-clip-text text-white about-title linear-gradient">
              Redirecting...
            </span>
          </h1>
        </div>
      </div>
    </section>
  );
};
