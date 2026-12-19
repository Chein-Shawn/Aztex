import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';

export default function AboutAztex(){
  const {t}=useTranslation();const [open,setOpen]=useState(false);
  return <><button className='button' type='button' onClick={()=>setOpen(true)}>{t('About Aztex')}</button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('About Aztex')} size='medium'>
      <p>{t('Aztex is based on the open-source project')} <a href='https://github.com/TeXlyre/texlyre' target='_blank' rel='noreferrer'>TeXlyre</a>{t(', modified for collaborative LaTeX reports. The modified application is licensed under AGPL-3.0-or-later.')}</p>
      <p>{t('Upstream copyright and license notices are preserved in the corresponding source.')}</p>
      <div className='lab-actions'>
        <a href={`${__BASE_PATH__}/source.zip`}>{t('Download corresponding source')}</a>
        <a href='https://github.com/Chein-Shawn/Aztex' target='_blank' rel='noreferrer'>{t('Project and support')}</a>
        <a href='https://github.com/Chein-Shawn/Aztex/blob/main/LICENSE' target='_blank' rel='noreferrer'>{t('License')}</a>
        <a href='https://texlyre.org/docs/intro' target='_blank' rel='noreferrer'>{t('Upstream documentation')}</a>
      </div>
    </Modal></>;
}
