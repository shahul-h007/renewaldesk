import Image from 'next/image';
import Link from 'next/link';
export function AuthArt() {
  return <aside className="rd-auth-art">
    <div>
      <Image priority unoptimized src="/desk/desk0.webp" alt="" width={480} height={394}/>
      <Image unoptimized src="/desk/chat0.webp" alt="" width={145} height={145}/>
      <Image unoptimized src="/desk/bell0.webp" alt="" width={112} height={112}/>
    </div>
    <h2>Keep your customers <span>coming back.</span></h2>
    <Link href="/demo">Try it with sample customers</Link>
  </aside>;
}
