import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { loadGoogleAdsTag } from '@/lib/google-ads';
import { contarPagina, medirTienda, medirWhatsapp } from '@/lib/analytics';
import AvisoCookies from './AvisoCookies';

export default function PublicSite() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (!import.meta.env.DEV) void loadGoogleAdsTag();
    // Google Analytics: solo mientras se está en la tienda
    medirTienda(true);
    document.addEventListener('click', medirWhatsapp);
    return () => {
      document.removeEventListener('click', medirWhatsapp);
      medirTienda(false);
    };
  }, []);

  useEffect(() => { contarPagina(); }, [pathname]);

  return (
    <>
      <Outlet />
      <AvisoCookies />
    </>
  );
}
