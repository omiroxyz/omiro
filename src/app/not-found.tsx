import { Go, PageHero } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";

export default function NotFound() {
  return (
    <main id="content" className="dark">
      <PageHero title="Nothing here," soft="sealed or not" text="This page does not exist." art={<Dither tone="dark" cell={5} edge={0.4} floor={0.35} />}><Go href="/" className="btn btn-violet">Home page</Go></PageHero>
    </main>
  );
}
