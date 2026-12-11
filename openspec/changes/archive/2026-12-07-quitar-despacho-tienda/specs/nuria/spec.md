# Spec Delta

## ADDED Requirements

### Requirement: Respuesta sobre entregas
Ante una pregunta de entrega (textos que contengan envío, despacho, retiro, entrega o llega), Nuria SHALL responder exactamente: «No hacemos despacho a domicilio. Puedes retirar gratis en el estudio (listo en 2 horas) o te lo entregamos en tu próxima cita.» Ningún chip, prompt ni respuesta de Nuria SHALL ofrecer despacho. El link de Ayuda del pie SHALL llamarse «Retiro y entrega» y SHALL enviar a Nuria la pregunta «¿Cómo funcionan el retiro y la entrega?».

#### Scenario: Preguntan por despacho
- **WHEN** la usuaria escribe «¿hacen despacho a Viña?»
- **THEN** Nuria responde con el texto exacto de este requisito y no menciona costos, comunas ni plazos de despacho

#### Scenario: Link de Ayuda del pie
- **WHEN** se pulsa «Retiro y entrega» en el pie
- **THEN** el panel se abre, aparece «¿Cómo funcionan el retiro y la entrega?» como mensaje de la usuaria y la respuesta es la de este requisito

#### Scenario: Chips sin despacho
- **WHEN** Nuria responde sobre devoluciones o recomienda productos
- **THEN** ninguno de los chips sugeridos contiene «despacho»
