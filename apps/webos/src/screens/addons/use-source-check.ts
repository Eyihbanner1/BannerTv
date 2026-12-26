import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addonPreview } from '../../data/addons';
import { describeInstallError } from '../../data/describe';

type Preview = {
  address: string;
  pending: boolean;
  issue?: string;
  catalogues?: boolean;
  streams?: boolean;
  name?: string;
};

// A viewer can inspect capabilities before adding a source. Never install from
// a preview, and discard stale answers when editing or receiving another link.
export function useSourceCheck(address: string) {
  const { t } = useTranslation();
  const [result, setResult] = useState<Preview>();
  if (result && result.address !== address) setResult(undefined);
  const current = result?.address === address ? result : undefined;
  const check = async () => {
    if (current?.pending) return;
    const request = { address, pending: true };
    setResult(request);
    const finish = (answer: Preview) =>
      setResult((active) => (active === request ? answer : active));
    try {
      const manifest = await addonPreview(address.trim());
      finish({
        address,
        pending: false,
        name: manifest.name,
        catalogues: manifest.catalogs.length > 0,
        streams: manifest.resources.some((r) => r.name === 'stream'),
      });
    } catch (error) {
      finish({ address, pending: false, issue: describeInstallError(t, error) });
    }
  };
  return { check, preview: current };
}

export function support(value?: boolean) {
  return value === undefined ? 'Not checked' : value ? 'Supported' : 'Not provided';
}
