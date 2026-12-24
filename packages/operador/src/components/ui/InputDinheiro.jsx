import Input from './Input'
import { mascaraDinheiro, dinheiroDe, paraNumero } from '../pdv/comum'

// Campo de valor em reais: o dono digita só números e vê "R$ 1.500,00" se formar,
// igual ao caixa. No campo numérico comum, "1.500" digitado à brasileira era lido
// como 1,5 e a cotação saía por R$ 1,50. Por fora o valor continua sendo o texto
// numérico de sempre ('1500'), então quem usa não muda a conta.
export default function InputDinheiro({ value, onChange, cru = false, ...props }) {
  const campo = {
    ...props, type: 'text', inputMode: 'numeric', placeholder: 'R$ 0,00', value: dinheiroDe(value),
    onChange: (e) => { const m = mascaraDinheiro(e.target.value); onChange(m && paraNumero(m) > 0 ? String(paraNumero(m)) : '') },
  }
  return cru ? <input {...campo} /> : <Input {...campo} />
}
